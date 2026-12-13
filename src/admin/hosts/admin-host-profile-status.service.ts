import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { HostProfileService } from '../../modules/host-profile/host-profile.service';
import type { OnboardingStatusDto } from '../../modules/host-profile/dto/onboarding-status.dto';
import { EmailService } from '../../services/email/email.service';
import { hostProfileReminderTemplate } from '../../services/email/templates/email-templates';
import { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';

/**
 * One unfinished step of a host's profile.
 *
 * `hostAction` separates what the host can fix themselves from what is
 * waiting on RideJoy (ID review). A reminder email
 * only nags about the first kind.
 */
export interface HostProfileGap {
  key: string;
  label: string;
  hostAction: boolean;
}

export interface HostProfileStatus {
  /** Every onboarding step done — the same bar that lets a host publish. */
  complete: boolean;
  percentComplete: number;
  missing: HostProfileGap[];
  /** When an admin last emailed this host a reminder, if ever. */
  lastRemindedAt: string | null;
}

export const PROFILE_REMINDER_ACTION = 'admin.host.profile_reminder';

/**
 * Reads the onboarding steps out of the host's own status check.
 *
 * The Checkr background check is deliberately left out: ops does not treat it
 * as part of a complete host profile, so it never counts as missing and never
 * appears in a reminder.
 */
export function profileGaps(s: OnboardingStatusDto): HostProfileGap[] {
  const st = s.steps;
  const gaps: HostProfileGap[] = [];
  if (!st.emailVerified)
    gaps.push({
      key: 'email',
      label: 'Verify email address',
      hostAction: true,
    });
  if (!st.phoneVerified)
    gaps.push({ key: 'phone', label: 'Verify phone number', hostAction: true });
  if (!st.basicProfileSubmitted)
    gaps.push({
      key: 'profile',
      label: 'Add name and mailing address',
      hostAction: true,
    });
  if (st.businessProfileSubmitted === false)
    gaps.push({
      key: 'business',
      label: 'Submit business details',
      hostAction: true,
    });
  if (st.businessDocumentsUploaded === false)
    gaps.push({
      key: 'business_docs',
      label: 'Upload business documents',
      hostAction: true,
    });
  if (!st.idDocumentsUploaded)
    gaps.push({
      key: 'id_docs',
      label: 'Upload photo ID (front and back)',
      hostAction: true,
    });
  else if (!st.idVerified)
    gaps.push({
      key: 'id_review',
      label: 'ID awaiting RideJoy review',
      hostAction: false,
    });
  if (!st.agreementsAccepted)
    gaps.push({
      key: 'agreements',
      label: 'Accept terms, privacy policy and consents',
      hostAction: true,
    });
  if (st.stripeConnectStatus !== 'enabled')
    gaps.push({
      key: 'payouts',
      label: 'Set up payouts (Stripe)',
      hostAction: true,
    });
  return gaps;
}

/** How many profile steps apply to this host, so the percentage is out of the
 *  same steps `profileGaps` checks rather than the app's Checkr-inclusive count. */
function profileStepCount(s: OnboardingStatusDto): number {
  // email, phone, profile, ID upload, ID review, agreements, payouts
  let n = 7;
  if (s.steps.businessProfileSubmitted !== undefined) n += 1;
  if (s.steps.businessDocumentsUploaded !== undefined) n += 1;
  return n;
}

export function profileProgress(s: OnboardingStatusDto): {
  complete: boolean;
  percentComplete: number;
  missing: HostProfileGap[];
} {
  const missing = profileGaps(s);
  // A missing ID upload means the review can't have happened either: that one
  // gap stands for two steps.
  const missingSteps =
    missing.length + (missing.some((g) => g.key === 'id_docs') ? 1 : 0);
  const total = profileStepCount(s);
  return {
    complete: missing.length === 0,
    percentComplete: Math.round(((total - missingSteps) / total) * 100),
    missing,
  };
}

/**
 * Whether a host has finished their profile, and an admin's way to nudge them
 * by email when they haven't. Shared by the booking views (a request is stuck
 * if its host can't take bookings) and the reminder endpoint.
 */
@Injectable()
export class AdminHostProfileStatusService {
  private readonly appUrl: string;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly hostProfiles: HostProfileService,
    private readonly email: EmailService,
    private readonly audit: AuditLogService,
    config: ConfigService,
  ) {
    // Same base the host invite uses.
    this.appUrl =
      config.get<string>('FRONTEND_URL') || 'http://192.168.18.69:4000';
  }

  async status(hostId: string): Promise<HostProfileStatus> {
    const [onboarding, lastRemindedAt] = await Promise.all([
      this.hostProfiles.getOnboardingStatus(hostId),
      this.lastReminder(hostId),
    ]);
    return { ...profileProgress(onboarding), lastRemindedAt };
  }

  /**
   * Completeness for many hosts at once, for a page of the bookings list.
   * Hosts whose status can't be read (deleted account) are left out rather
   * than failing the page.
   */
  async completeness(hostIds: string[]): Promise<Map<string, boolean>> {
    const unique = [...new Set(hostIds.filter(Boolean))];
    const entries = await Promise.all(
      unique.map(async (id) => {
        try {
          const s = await this.hostProfiles.getOnboardingStatus(id);
          return [id, profileGaps(s).length === 0] as const;
        } catch {
          return null;
        }
      }),
    );
    return new Map(entries.filter((e): e is [string, boolean] => e !== null));
  }

  async sendReminder(
    hostId: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<{ sentTo: string; missing: HostProfileGap[]; sentAt: string }> {
    const user = await this.users.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('Host not found');
    if (!user.email) {
      throw new BadRequestException(
        'This host has no email address to send a reminder to.',
      );
    }
    if (user.suspended) {
      throw new BadRequestException(
        'This account is suspended. Reinstate it before sending reminders.',
      );
    }

    const onboarding = await this.hostProfiles.getOnboardingStatus(hostId);
    const { complete, percentComplete, missing } = profileProgress(onboarding);
    if (complete) {
      throw new ConflictException("This host's profile is already complete.");
    }
    const todo = missing.filter((g) => g.hostAction);
    if (todo.length === 0) {
      throw new ConflictException(
        'Nothing is left for the host to do — the remaining steps are waiting on RideJoy review.',
      );
    }

    await this.email.sendEmail(
      user.email,
      'Finish your RideJoy host profile',
      hostProfileReminderTemplate({
        hostName: user.preferredName || user.firstName || 'there',
        steps: todo.map((g) => g.label),
        percentComplete,
        url: `${this.appUrl}/onboarding`,
      }),
    );

    await this.audit.write({
      adminUserId: admin.sub,
      action: PROFILE_REMINDER_ACTION,
      targetType: 'user',
      targetId: hostId,
      payload: { email: user.email, steps: todo.map((g) => g.key) },
      ipAddress: ipAddress ?? undefined,
    });

    return {
      sentTo: user.email,
      missing,
      sentAt: new Date().toISOString(),
    };
  }

  private async lastReminder(hostId: string): Promise<string | null> {
    // created_at is a zone-less timestamp holding UTC; rendering it in SQL
    // keeps the driver from reading it as local time and shifting it.
    const rows: Array<{ at: string }> = await this.users.manager.query(
      `SELECT to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
       FROM admin_audit_log
       WHERE action = $1 AND target_type = 'user' AND target_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [PROFILE_REMINDER_ACTION, hostId],
    );
    return rows[0]?.at ?? null;
  }
}
