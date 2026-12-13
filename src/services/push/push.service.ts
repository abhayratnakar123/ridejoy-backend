import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  App,
  cert,
  Credential,
  getApp,
  getApps,
  initializeApp,
  ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { readFileSync } from 'fs';
import { isAbsolute, resolve } from 'path';
import { DeviceToken, DevicePlatform } from './entities/device-token.entity';
import { PushChannel } from './push-types';
import { NotificationsService } from '../../notifications/notifications.service';

export interface PushPayload {
  title: string;
  body: string;
  /**
   * Routing payload read by the app on tap. Build it with the helpers in
   * `push-types.ts` — the app only routes on types from that vocabulary.
   */
  data?: Record<string, string | null | undefined>;
  /** Android notification channel. Defaults to `default`. */
  channel?: PushChannel;
  /**
   * Also list this in the user's in-app notification inbox. Defaults to true;
   * pass false for throwaway sends such as the `/devices/test` probe.
   */
  inApp?: boolean;
}

export type PushCredentialSource = 'json' | 'path' | 'none';

/** Non-secret snapshot of the push subsystem, for the diagnostic endpoint. */
export interface PushStatus {
  /** True when Firebase Admin initialized — pushes are actually sent, not mocked. */
  initialized: boolean;
  /** Which env var supplied the service account (or 'none' → mock mode). */
  credentialSource: PushCredentialSource;
  /** Firebase project id from the service account, if any (safe to expose). */
  projectId: string | null;
}

/** Result of a live diagnostic send. */
export interface PushDiagnostics extends PushStatus {
  /** 'mock' = no credentials, nothing left the server; 'live' = FCM was called. */
  mode: 'mock' | 'live';
  deviceCount: number;
  /** Present only in live mode. */
  successCount?: number;
  failureCount?: number;
  /** FCM error codes for failed sends (e.g. registration-token-not-registered). */
  errors?: string[];
}

/**
 * Sends push notifications via Firebase Cloud Messaging (FCM), mirroring the
 * best-effort, console-mock-in-dev style of EmailService / TwilioService.
 *
 * Credentials come from a Firebase Admin SDK *service account* (NOT the
 * google-services.json / GoogleService-Info.plist client files). When no
 * credentials are configured, calls are logged to the console instead of sent.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private app: App | null = null;
  private credentialSource: PushCredentialSource = 'none';
  private projectId: string | null = null;

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(DeviceToken)
    private readonly deviceTokenRepo: Repository<DeviceToken>,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    const credential = this.loadCredential();
    if (!credential) {
      this.logger.warn(
        'Firebase service account not configured — push notifications will be mocked to the console.',
      );
      return;
    }
    try {
      this.app =
        getApps().length > 0 ? getApp() : initializeApp({ credential });
      this.logger.log('Firebase Admin initialized for push notifications.');
    } catch (err) {
      this.logger.error('Failed to initialize Firebase Admin', err as Error);
    }
  }

  /** Reads the service account from JSON env var (preferred) or a file path. */
  private loadCredential(): Credential | null {
    const json = this.configService.get<string>(
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    );
    if (json && json.trim()) {
      try {
        const parsed = JSON.parse(json) as ServiceAccount & {
          project_id?: string;
        };
        this.credentialSource = 'json';
        this.projectId = parsed.projectId ?? parsed.project_id ?? null;
        return cert(parsed);
      } catch (err) {
        this.logger.error(
          'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON',
          err as Error,
        );
        return null;
      }
    }
    const path = this.configService.get<string>(
      'FIREBASE_SERVICE_ACCOUNT_PATH',
    );
    if (path && path.trim()) {
      // Resolve relative paths from the project root (process.cwd()), NOT this
      // module's compiled location under dist/, so `./secrets/foo.json` works.
      const resolved = isAbsolute(path) ? path : resolve(process.cwd(), path);
      try {
        const parsed = JSON.parse(
          readFileSync(resolved, 'utf8'),
        ) as ServiceAccount & { project_id?: string };
        this.credentialSource = 'path';
        this.projectId = parsed.projectId ?? parsed.project_id ?? null;
        return cert(parsed);
      } catch (err) {
        this.logger.error(
          `Failed to load Firebase service account from ${resolved}`,
          err as Error,
        );
        return null;
      }
    }
    return null;
  }

  /** Non-secret snapshot of push config — safe to expose via a diagnostic route. */
  getStatus(): PushStatus {
    return {
      initialized: this.app !== null,
      credentialSource: this.credentialSource,
      projectId: this.projectId,
    };
  }

  /** Count of devices registered to a user. */
  async deviceCountForUser(userId: string): Promise<number> {
    return this.deviceTokenRepo.count({ where: { userId } });
  }

  /**
   * End-to-end diagnostic for one user. In mock mode (no credentials) it reports
   * that nothing was sent — this is the tell-tale for a missing env var. In live
   * mode it actually calls FCM and returns the per-token success/failure so a
   * *reachable-but-broken* setup (dead token, wrong project) is distinguishable
   * from a *not-configured* one.
   */
  async diagnose(userId: string): Promise<PushDiagnostics> {
    const status = this.getStatus();
    const tokens = await this.deviceTokenRepo.find({ where: { userId } });
    const base = { ...status, deviceCount: tokens.length };

    if (!this.app) {
      return { ...base, mode: 'mock' };
    }
    if (tokens.length === 0) {
      return {
        ...base,
        mode: 'live',
        successCount: 0,
        failureCount: 0,
        errors: [],
      };
    }

    try {
      const res = await getMessaging(this.app).sendEachForMulticast({
        tokens: tokens.map((t) => t.token),
        notification: {
          title: 'RideJoy diagnostic 🔧',
          body: 'Push diagnostic — if you see this, live delivery works.',
        },
        data: { type: 'diagnostic' },
      });
      const errors = res.responses
        .filter((r) => !r.success)
        .map((r) => r.error?.code ?? 'unknown');
      return {
        ...base,
        mode: 'live',
        successCount: res.successCount,
        failureCount: res.failureCount,
        errors,
      };
    } catch (err) {
      return {
        ...base,
        mode: 'live',
        successCount: 0,
        failureCount: tokens.length,
        errors: [(err as Error).message],
      };
    }
  }

  /**
   * Registers (or refreshes) a device token for a user.
   *
   * Idempotent on `(userId, deviceId)` when the app sends a device id, so a
   * rotated FCM token *replaces* the row for that phone instead of adding a
   * second one — otherwise every rotation leaves a dead token behind that we
   * keep pushing to. Falls back to token-identity for older clients.
   */
  async registerToken(
    userId: string,
    token: string,
    platform: DevicePlatform,
    deviceId?: string | null,
  ): Promise<void> {
    const now = new Date();

    if (deviceId) {
      const forDevice = await this.deviceTokenRepo.findOne({
        where: { userId, deviceId },
      });
      if (forDevice) {
        // The token is unique across the table; if some other row already holds
        // the new token (same phone registered before it sent a device id, or a
        // handset that changed hands) that row is stale by definition.
        if (forDevice.token !== token) {
          await this.deviceTokenRepo.delete({ token });
        }
        forDevice.token = token;
        forDevice.platform = platform;
        forDevice.lastUsedAt = now;
        await this.deviceTokenRepo.save(forDevice);
        return;
      }
    }

    const existing = await this.deviceTokenRepo.findOne({ where: { token } });
    if (existing) {
      existing.userId = userId;
      existing.platform = platform;
      if (deviceId) existing.deviceId = deviceId;
      existing.lastUsedAt = now;
      await this.deviceTokenRepo.save(existing);
      return;
    }

    await this.deviceTokenRepo.save(
      this.deviceTokenRepo.create({
        userId,
        token,
        platform,
        deviceId: deviceId ?? null,
        lastUsedAt: now,
      }),
    );
  }

  /**
   * Removes a token (call on logout / when the app reports it's gone). Scoped to
   * the owner: a token is a bearer-ish string, and an unscoped delete would let
   * any authenticated caller silence another user's device.
   */
  async removeToken(userId: string, token: string): Promise<void> {
    await this.deviceTokenRepo.delete({ userId, token });
  }

  /**
   * Drops this user's registration for one device — what logout needs.
   *
   * Prefers `deviceId` because it survives an FCM token rotation: a phone whose
   * token changed since login would otherwise leave its old row behind, and
   * that row keeps this user's bookings and chats pushing to a handset they
   * signed out of. Falls back to token identity for clients that don't send a
   * device id. Both lookups are scoped to `userId`, so a caller can never
   * unregister somebody else's phone.
   *
   * Returns how many rows were removed (0 is normal — the app may have already
   * called DELETE /devices/:token, or never registered).
   */
  async removeForDevice(
    userId: string,
    opts: { deviceId?: string | null; token?: string | null },
  ): Promise<number> {
    if (opts.deviceId) {
      const res = await this.deviceTokenRepo.delete({
        userId,
        deviceId: opts.deviceId,
      });
      return res.affected ?? 0;
    }
    if (opts.token) {
      const res = await this.deviceTokenRepo.delete({
        userId,
        token: opts.token,
      });
      return res.affected ?? 0;
    }
    return 0;
  }

  /**
   * Sends a notification to every device registered to a user. Best-effort:
   * never throws to the caller, and prunes tokens FCM reports as dead.
   * Returns the number of device tokens the push was dispatched to (0 when the
   * user has no registered devices).
   */
  async sendToUser(userId: string, payload: PushPayload): Promise<number> {
    // Recorded BEFORE the device lookup: a user with no registered phone (or
    // notifications switched off) still gets the inbox entry, which is the
    // point of having an inbox. The row's id rides along in the push so the app
    // can mark it read when the push itself is tapped.
    let outgoing = payload;
    if (payload.inApp !== false) {
      const saved = await this.notifications.record(userId, payload);
      if (saved) {
        outgoing = {
          ...payload,
          data: { ...payload.data, notificationId: saved.id },
        };
      }
    }

    const tokens = await this.deviceTokenRepo.find({ where: { userId } });
    if (tokens.length === 0) return 0;
    await this.sendToTokens(
      tokens.map((t) => t.token),
      outgoing,
    );
    return tokens.length;
  }

  /**
   * FCM rejects a `data` map containing anything but strings, and it rejects the
   * *whole* message — so one stray null would silently kill a notification.
   * Drop empty entries and coerce the rest.
   */
  private stringifyData(
    data: Record<string, string | null | undefined> | undefined,
  ): Record<string, string> | undefined {
    if (!data) return undefined;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value === null || value === undefined || value === '') continue;
      out[key] = String(value);
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }

  /** Sends to a raw list of tokens. */
  async sendToTokens(tokens: string[], payload: PushPayload): Promise<void> {
    if (tokens.length === 0) return;

    const data = this.stringifyData(payload.data);
    const channelId = payload.channel ?? PushChannel.default;

    if (!this.app) {
      this.logger.log(`[MOCK Push] → ${tokens.length} device(s)`);
      console.log(`\n========== PUSH MOCK ==========`);
      console.log(`Tokens: ${tokens.join(', ')}`);
      console.log(`Title: ${payload.title}`);
      console.log(`Body: ${payload.body}`);
      console.log(`Channel: ${channelId}`);
      if (data) console.log(`Data: ${JSON.stringify(data)}`);
      console.log(`===============================\n`);
      return;
    }

    try {
      const res = await getMessaging(this.app).sendEachForMulticast({
        tokens,
        notification: { title: payload.title, body: payload.body },
        data,
        android: {
          priority: 'high',
          notification: { channelId, sound: 'default' },
        },
        apns: { payload: { aps: { sound: 'default' } } },
      });

      // Prune tokens FCM no longer recognizes (app uninstalled / token rotated).
      const dead: string[] = [];
      res.responses.forEach((r, i) => {
        if (
          !r.success &&
          (r.error?.code === 'messaging/registration-token-not-registered' ||
            r.error?.code === 'messaging/invalid-registration-token' ||
            r.error?.code === 'messaging/invalid-argument')
        ) {
          dead.push(tokens[i]);
        }
      });
      if (dead.length > 0) {
        await this.deviceTokenRepo.delete(dead.map((token) => ({ token })));
        this.logger.log(`Pruned ${dead.length} dead device token(s).`);
      }
      this.logger.log(
        `Push sent: ${res.successCount} ok, ${res.failureCount} failed.`,
      );
    } catch (err) {
      this.logger.error('Failed to send push notification', err as Error);
    }
  }
}
