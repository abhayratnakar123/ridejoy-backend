import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CloudinaryService } from '../services/cloudinary/cloudinary.service';
import { AccountDeletionLogService } from './account-deletion-log.service';
import type { AccountDeletedBy } from './entities/account-deletion-log.entity';

/** Something that has to be settled before the account can go. */
export interface ErasureBlocker {
  code: string;
  label: string;
  count: number;
}

export interface ErasureCount {
  label: string;
  count: number;
}

export interface ErasurePreview {
  blockers: ErasureBlocker[];
  /** Data that is only this user's, deleted outright. */
  deletes: ErasureCount[];
  /** Records shared with someone else, kept and shown as "Deleted user". */
  keeps: ErasureCount[];
}

export interface EraseOptions {
  deletedBy: AccountDeletedBy;
  deletedByAdminId?: string | null;
  reason?: string | null;
}

type Params = { id: string; email: string | null; phone: string | null };

/** A count, or a delete, over one slice of the user's data. */
interface Part {
  label: string;
  /** FROM + WHERE, parameterised as $1 id, $2 email, $3 phone. */
  where: string;
  table: string;
}

/**
 * What is only this user's, in the order it is deleted. Children that hang off
 * these rows (property media and calendars, listings, memory likes, ticket
 * events, …) go with them through their own ON DELETE CASCADE.
 */
const OWN: Part[] = [
  { label: 'Properties (with their photos, calendars and listings)', table: 'properties', where: 'owner_id = $1' },
  { label: 'Listings', table: 'listings', where: 'host_id = $1' },
  { label: 'Cancellation policies', table: 'cancellation_policies', where: 'host_id = $1' },
  { label: 'Business profiles', table: 'business_profiles', where: 'user_id = $1' },
  { label: 'Business host records', table: 'business_hosts', where: 'user_id = $1' },
  { label: 'Co-host memberships', table: 'co_hosts', where: 'primary_host_id = $1 OR co_host_user_id = $1' },
  { label: 'Favorites', table: 'traveler_favorites', where: 'user_id = $1' },
  { label: 'Traveler profile', table: 'traveler_profiles', where: 'user_id = $1' },
  { label: 'Stay memories (posts)', table: 'stay_memories', where: 'author_id = $1' },
  { label: 'Travel journal photos', table: 'journal_photos', where: 'user_id = $1' },
  { label: 'Memory likes', table: 'memory_likes', where: 'user_id = $1' },
  { label: 'Memory saves', table: 'memory_saves', where: 'user_id = $1' },
  { label: 'ID verifications', table: 'id_verifications', where: 'user_id = $1' },
  { label: 'Background checks', table: 'checkr_reports', where: 'user_id = $1' },
  { label: 'Badges', table: 'user_badges', where: 'user_id = $1' },
  { label: 'Onboarding form answers', table: 'form_submissions', where: 'user_id = $1' },
  { label: 'Terms acceptances', table: 'terms_acceptances', where: 'user_id = $1' },
  {
    label: 'Support tickets',
    table: 'contact_queries',
    where: 'user_id = $1 OR (user_id IS NULL AND $2::text IS NOT NULL AND lower(email) = lower($2))',
  },
  { label: 'Contact change requests', table: 'contact_change_requests', where: 'user_id = $1' },
  { label: 'Waitlist signups', table: 'early_access_signups', where: '$1::uuid IS NOT NULL AND $2::text IS NOT NULL AND lower(email) = lower($2)' },
  { label: 'Notifications', table: 'notifications', where: 'user_id = $1' },
  { label: 'Devices', table: 'device_tokens', where: 'user_id = $1' },
  { label: 'Sessions', table: 'refresh_tokens', where: 'user_id = $1' },
  { label: 'Password reset tokens', table: 'password_reset_tokens', where: 'user_id = $1' },
  { label: 'Email verification tokens', table: 'email_verification_tokens', where: 'user_id = $1' },
  {
    label: 'One-time codes',
    table: 'otp_codes',
    where: 'user_id = $1 OR ($2::text IS NOT NULL AND email = $2) OR ($3::text IS NOT NULL AND phone = $3)',
  },
  { label: 'Analytics events', table: 'user_events', where: 'owner_id = $1' },
  { label: 'Listing analytics', table: 'listing_metrics_daily', where: 'owner_id = $1' },
  { label: 'Roles', table: 'user_roles', where: 'user_id = $1' },
];

/** Shared with someone else — kept, and the user shows as "Deleted user". */
const SHARED: Part[] = [
  { label: 'Bookings', table: 'bookings', where: 'traveler_id = $1 OR host_id = $1' },
  { label: 'Reviews written or received', table: 'reviews', where: 'author_id = $1 OR recipient_id = $1' },
  { label: 'Conversations', table: 'conversations', where: 'traveler_id = $1 OR host_id = $1' },
  { label: 'Reports filed or received', table: 'reports', where: 'reporter_id = $1 OR reported_user_id = $1' },
  { label: 'Payouts', table: 'payouts', where: 'host_id = $1' },
  { label: 'Referrals', table: 'referrals', where: 'referrer_user_id = $1 OR referred_user_id = $1' },
];

const MINE = '(b.traveler_id = $1 OR b.host_id = $1)';

/** Money or trips still moving. Any of these blocks the delete. */
const BLOCKERS: { code: string; label: string; sql: string }[] = [
  {
    code: 'active_bookings',
    label: 'Upcoming or active bookings',
    sql: `SELECT COUNT(*) FROM bookings b WHERE ${MINE} AND b.status IN ('pending', 'awaiting_host', 'confirmed')`,
  },
  {
    code: 'disputed_bookings',
    label: 'Disputed bookings (refund stuck)',
    sql: `SELECT COUNT(*) FROM bookings b WHERE ${MINE} AND b.status = 'disputed'`,
  },
  {
    code: 'payments_processing',
    label: 'Payments still processing',
    sql: `SELECT COUNT(*) FROM bookings b WHERE ${MINE} AND b.payment_status = 'processing'`,
  },
  {
    code: 'open_refunds',
    label: 'Refund decisions not settled',
    sql: `SELECT COUNT(*) FROM booking_refund_adjudications a JOIN bookings b ON b.id = a.booking_id
           WHERE ${MINE} AND a.status IN ('pending', 'settling', 'failed')`,
  },
  {
    code: 'open_payouts',
    label: 'Payouts pending or failed',
    sql: `SELECT COUNT(*) FROM payouts WHERE host_id = $1 AND status IN ('pending', 'failed')`,
  },
];

/** Columns the shell keeps; every other nullable column on `users` is wiped. */
const KEEP = new Set(['id', 'created_at', 'updated_at', 'deleted_at', 'erased_at']);

/** Never a valid bcrypt hash, so no password can ever match it. */
const UNUSABLE_PASSWORD = '!erased';

/**
 * Permanent account deletion, for both the admin console and the app's own
 * "Delete my account".
 *
 * Everything that is only the user's is deleted. Records they share with
 * another person — bookings, reviews, conversations, reports, payouts — stay,
 * because they are the other person's history too (a traveler's receipt, a
 * host's earnings). The `users` row is kept as an empty shell so those records
 * still resolve: every personal column is wiped, the password made unusable,
 * the email and phone freed for a new signup, and `erased_at` set so the
 * account can never be restored.
 *
 * Refused while money or trips are still moving (see BLOCKERS) — those have to
 * be settled first, or a traveler loses a trip they paid for.
 */
@Injectable()
export class AccountErasureService {
  private readonly logger = new Logger(AccountErasureService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly deletionLog: AccountDeletionLogService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  async preview(userId: string): Promise<ErasurePreview> {
    const user = await this.load(this.dataSource.manager, userId);
    const p = params(user);
    const [blockers, deletes, keeps] = await Promise.all([
      this.blockers(this.dataSource.manager, p),
      this.counts(this.dataSource.manager, OWN, p),
      this.counts(this.dataSource.manager, SHARED, p),
    ]);
    return { blockers, deletes, keeps };
  }

  async erase(userId: string, options: EraseOptions): Promise<void> {
    const documentKeys = await this.dataSource.transaction(async (m) => {
      // Locked so a booking can't land between the check and the delete.
      const user = await m
        .getRepository(User)
        .createQueryBuilder('u')
        .withDeleted()
        .setLock('pessimistic_write')
        .where('u.id = :id', { id: userId })
        .getOne();
      if (!user) throw new NotFoundException(`User ${userId} not found`);
      if (user.erasedAt) throw new ConflictException('This account has already been deleted');

      const p = params(user);
      const blockers = await this.blockers(m, p);
      if (blockers.length) {
        throw new ConflictException({
          message: `Can't delete this account yet: ${blockers.map((b) => `${b.count} ${b.label.toLowerCase()}`).join(', ')}.`,
          blockers,
        });
      }

      // Snapshot first, on the same transaction, so the log and the delete
      // succeed or fail together.
      await this.deletionLog.record(user, {
        deletedBy: options.deletedBy,
        deletedByAdminId: options.deletedByAdminId ?? null,
        reason: options.reason ?? null,
        manager: m,
      });

      for (const part of OWN) {
        await m.query(`DELETE FROM ${part.table} WHERE ${part.where}`, args(part, p));
      }
      await this.scrub(m, userId);

      return [user.idDocumentFrontKey, user.idDocumentBackKey].filter((k): k is string => Boolean(k));
    });

    // The ID document images live in Cloudinary. Best effort, after commit:
    // the account is gone either way, and a storage hiccup must not undo it.
    for (const key of documentKeys) {
      try {
        await this.cloudinary.deleteImage(key);
      } catch (err) {
        this.logger.error(`Erased user ${userId} but could not delete ID image ${key}`, err as Error);
      }
    }
    this.logger.log(`Erased user ${userId} (${options.deletedBy})`);
  }

  private async load(m: EntityManager, userId: string): Promise<User> {
    const user = await m.findOne(User, { where: { id: userId }, withDeleted: true });
    if (!user) throw new NotFoundException(`User ${userId} not found`);
    return user;
  }

  private async blockers(m: EntityManager, p: Params): Promise<ErasureBlocker[]> {
    const out: ErasureBlocker[] = [];
    for (const b of BLOCKERS) {
      const [row] = await m.query<{ count: string }[]>(b.sql, [p.id]);
      const count = Number(row?.count ?? 0);
      if (count > 0) out.push({ code: b.code, label: b.label, count });
    }
    return out;
  }

  private async counts(m: EntityManager, parts: Part[], p: Params): Promise<ErasureCount[]> {
    const out: ErasureCount[] = [];
    for (const part of parts) {
      const [row] = await m.query<{ count: string }[]>(
        `SELECT COUNT(*) FROM ${part.table} WHERE ${part.where}`,
        args(part, p),
      );
      const count = Number(row?.count ?? 0);
      if (count > 0) out.push({ label: part.label, count });
    }
    return out;
  }

  /**
   * Empties the user row. Driven by the live column list rather than a
   * hand-kept one, so a column added later is wiped too instead of leaking.
   */
  private async scrub(m: EntityManager, userId: string): Promise<void> {
    const columns = await m.query<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'users' AND is_nullable = 'YES'`,
    );
    const wipe = columns.map((c) => c.column_name).filter((c) => !KEEP.has(c));
    const sets = [
      ...wipe.map((c) => `"${c}" = NULL`),
      `password_hash = $2`,
      `email_verified = false`,
      `phone_verified = false`,
      `id_verified = false`,
      `suspended = true`,
      `deleted_at = COALESCE(deleted_at, now())`,
      `erased_at = now()`,
    ];
    await m.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1`, [userId, UNUSABLE_PASSWORD]);
  }
}

function params(user: User): Params {
  return { id: user.id, email: user.email ?? null, phone: user.phone ?? null };
}

/** Only the placeholders a clause uses, so Postgres can type every one. */
function args(part: Part, p: Params): unknown[] {
  const n = part.where.includes('$3') ? 3 : part.where.includes('$2') ? 2 : 1;
  return [p.id, p.email, p.phone].slice(0, n);
}
