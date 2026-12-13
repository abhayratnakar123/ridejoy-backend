import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppVersion } from './entities/app-version.entity';
import { StoreVersionsService } from './store-versions.service';
import { AppPlatform } from './dto/app-version-query.dto';
import {
  AppVersionResponseDto,
  ClientVersionVerdictDto,
  PlatformVersionDto,
} from './dto/app-version-response.dto';

/**
 * Used when a platform row is missing or the database is unreachable.
 * Deliberately permissive: every mobile client calls this on launch, so a bad
 * row or a dropped connection must never force-update the entire install base.
 * Failing open costs a stale version banner; failing closed locks everyone out.
 */
const FALLBACK: PlatformVersionDto = {
  latestVersion: '0.0.0',
  updateRequired: false,
  storeUrl: null,
  releaseNotes: null,
};

/**
 * How long a successful read is reused before hitting Postgres again. This
 * endpoint is called by every client on every launch, so it must not be one
 * query per request; 30s still lets ops flip the kill switch and see it take
 * effect almost immediately, with no redeploy or restart.
 */
export const APP_VERSION_CACHE_MS = 30_000;

type Versions = { android: PlatformVersionDto; ios: PlatformVersionDto };

@Injectable()
export class AppVersionService {
  private readonly logger = new Logger(AppVersionService.name);
  private cache: { value: Versions; expiresAt: number } | null = null;
  /** Set once a read has failed, so the reason is logged once, not per request. */
  private lastFailureLogged: string | null = null;

  constructor(
    @InjectRepository(AppVersion)
    private readonly versions: Repository<AppVersion>,
    private readonly stores: StoreVersionsService,
  ) {}

  /**
   * What the apps are told: the version live in each store (read
   * automatically), falling back to the saved number when a store can't be
   * read. The saved row now means "the version everyone must reach" when
   * update_required is on — so it only forces an update once that version is
   * really in the store, and can never push riders to a version that isn't.
   */
  private async effective(): Promise<Versions> {
    const saved = await this.load();
    let live: { ios: string | null; android: string | null } = {
      ios: null,
      android: null,
    };
    try {
      live = await this.stores.live();
    } catch {
      /* fall back to the saved numbers */
    }
    return {
      android: merge(saved.android, live.android),
      ios: merge(saved.ios, live.ios),
    };
  }

  /** Saved rows as stored, for the admin screen. */
  async saved(): Promise<
    Versions & { live: { ios: string | null; android: string | null } }
  > {
    this.cache = null;
    const saved = await this.load();
    let live = { ios: null as string | null, android: null as string | null };
    try {
      live = await this.stores.live();
    } catch {
      /* shown as unknown */
    }
    return { ...saved, live };
  }

  /** Admin: set the version everyone must reach, and whether it's required. */
  async update(
    platform: AppPlatform,
    patch: {
      latestVersion?: string;
      updateRequired?: boolean;
      releaseNotes?: string | null;
    },
  ): Promise<void> {
    const row =
      (await this.versions.findOne({ where: { platform } })) ??
      this.versions.create({
        platform,
        latestVersion: '0.0.0',
        updateRequired: false,
      });
    if (patch.latestVersion !== undefined)
      row.latestVersion = patch.latestVersion;
    if (patch.updateRequired !== undefined)
      row.updateRequired = patch.updateRequired;
    if (patch.releaseNotes !== undefined) row.releaseNotes = patch.releaseNotes;
    await this.versions.save(row);
    this.cache = null;
  }

  async getVersions(
    platform?: AppPlatform,
    currentVersion?: string,
  ): Promise<AppVersionResponseDto> {
    const config = await this.effective();

    let client: ClientVersionVerdictDto | null = null;
    if (platform && currentVersion) {
      const target = config[platform];
      client = {
        platform,
        currentVersion,
        updateAvailable:
          compareVersions(currentVersion, target.latestVersion) < 0,
        updateRequired: target.updateRequired,
      };
    }

    return { android: config.android, ios: config.ios, client };
  }

  private async load(): Promise<Versions> {
    const now = Date.now();
    if (this.cache && this.cache.expiresAt > now) return this.cache.value;

    try {
      const rows = await this.versions.find();
      const value: Versions = {
        android: toDto(
          rows.find((row) => row.platform === AppPlatform.android),
        ),
        ios: toDto(rows.find((row) => row.platform === AppPlatform.ios)),
      };

      this.cache = { value, expiresAt: now + APP_VERSION_CACHE_MS };
      this.lastFailureLogged = null;
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (this.lastFailureLogged !== message) {
        this.logger.error(`Could not read app versions: ${message}`);
        this.lastFailureLogged = message;
      }

      // Serve the last good copy even though it has expired — a database blip
      // shouldn't wipe out a config that was valid seconds ago.
      return this.cache?.value ?? { android: FALLBACK, ios: FALLBACK };
    }
  }
}

/**
 * Live store version wins as "latest". "Required" only holds when the saved
 * must-have version is already live — otherwise riders would be sent to a
 * store that has nothing newer for them (a lock-out).
 */
function merge(
  saved: PlatformVersionDto,
  live: string | null,
): PlatformVersionDto {
  if (!live) return saved;
  return {
    ...saved,
    latestVersion: live,
    updateRequired:
      saved.updateRequired && compareVersions(saved.latestVersion, live) <= 0,
  };
}

/** Maps a row to the wire shape, filling anything missing from FALLBACK. */
function toDto(row: AppVersion | undefined): PlatformVersionDto {
  if (!row) return { ...FALLBACK };

  return {
    latestVersion: str(row.latestVersion) ?? FALLBACK.latestVersion,
    updateRequired: row.updateRequired === true,
    storeUrl: str(row.storeUrl),
    releaseNotes: str(row.releaseNotes),
  };
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Compares dotted numeric versions: -1 if a < b, 0 if equal, 1 if a > b.
 * Missing segments count as 0, so "1.2" === "1.2.0". Pre-release and build
 * suffixes are stripped — "1.2.0-beta.1" compares equal to "1.2.0", which is
 * what we want for a force-update gate: a beta of 1.2.0 is not below it.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .split(/[-+]/)[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isNaN(n) ? 0 : n;
      });

  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}
