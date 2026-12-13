import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../../modules/auth/entities/refresh-token.entity';
import { MessagingRealtime } from '../../messaging/messaging.realtime';
import { Listing } from '../../listings/entities/listing.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { Report } from '../../reports/entities/report.entity';
import { Review } from '../../reviews/entities/review.entity';
import { AuditLogService } from '../audit/audit-log.service';
import {
  AccountErasureService,
  type ErasurePreview,
} from '../../account-deletion-log/account-erasure.service';
import { UserListQueryDto } from './dto/user-list-query.dto';
import {
  toHostResponse,
  toPayoutSummary,
  type PayoutRow,
  type ResponseRow,
} from './profile-summaries';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

/** Credential and ID-document columns that must never leave the API on a user
 *  payload. Typed against `User` so a renamed or newly-added column is a
 *  compile error here rather than a quiet leak — `idDocumentUrl` was missed
 *  once already because the list was written by hand. */
const NEVER_SEND = [
  'passwordHash',
  'idNumber',
  'idDocumentUrl',
  'idDocumentFrontUrl',
  'idDocumentBackUrl',
  'idDocumentFrontKey',
  'idDocumentBackKey',
] as const satisfies readonly (keyof User)[];

@Injectable()
export class AdminUsersService {
  private readonly logger = new Logger(AdminUsersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Report) private readonly reports: Repository<Report>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    private readonly audit: AuditLogService,
    private readonly dataSource: DataSource,
    private readonly realtime: MessagingRealtime,
    private readonly erasure: AccountErasureService,
  ) {}

  async list(
    q: UserListQueryDto,
  ): Promise<{ data: User[]; next_cursor: string | null; total: number }> {
    const limit = q.limit ?? 50;

    const qb = this.users
      .createQueryBuilder('u')
      .withDeleted()
      .leftJoinAndSelect('u.userRoles', 'ur')
      .leftJoinAndSelect('ur.role', 'r')
      // The users table renders name, email, role, status, ID-verified and
      // joined date. Selecting the whole entity shipped 57 columns per row —
      // including id_number and the ID document URLs — to render eight.
      .select([
        'u.id',
        'u.email',
        'u.firstName',
        'u.lastName',
        'u.profilePhotoUrl',
        'u.suspended',
        'u.deletedAt',
        'u.erasedAt',
        'u.idVerified',
        'u.checkrStatus',
        'u.createdAt',
        'ur.id',
        'r.id',
        'r.name',
      ])
      // Property paths (createdAt, not created_at): `.take()` resolves ORDER BY
      // columns via entity metadata and crashes on raw column names.
      .orderBy('u.createdAt', 'DESC')
      .addOrderBy('u.id', 'DESC');

    // Admin accounts are the ops team, not customers — never surface them in the
    // users list. Kept server-side so pagination page sizes stay consistent.
    qb.andWhere(
      `NOT EXISTS (
        SELECT 1 FROM user_roles ur_admin
        JOIN roles r_admin ON r_admin.id = ur_admin.role_id
        WHERE ur_admin.user_id = u.id AND r_admin.name = 'admin'
      )`,
    );

    if (q.q) {
      // Match email or name — CONCAT_WS skips NULL name parts, so "jane doe",
      // "jane", and "doe" all hit a user named Jane Doe.
      qb.andWhere(
        "(u.email ILIKE :q OR CONCAT_WS(' ', u.first_name, u.last_name) ILIKE :q)",
        { q: `%${q.q}%` },
      );
    }

    if (q.role && q.role.length > 0) {
      qb.andWhere('r.name IN (:...roles)', { roles: q.role });
    }

    if (q.status === 'active') {
      qb.andWhere('u.suspended = false').andWhere('u.deleted_at IS NULL');
    } else if (q.status === 'suspended') {
      qb.andWhere('u.suspended = true').andWhere('u.deleted_at IS NULL');
    } else if (q.status === 'deleted') {
      qb.andWhere('u.deleted_at IS NOT NULL');
    } else {
      // default: exclude deleted
      qb.andWhere('u.deleted_at IS NULL');
    }

    // Total for the current filters, counted before the cursor clause so it
    // stays fixed as the admin pages forward (the table shows "13–24 of N").
    // `getCount()` emits COUNT(DISTINCT u.id), so the userRoles join can't
    // inflate it.
    const total = await qb.clone().getCount();

    const cursor = decodeCursor(q.cursor);
    if (cursor) {
      qb.andWhere(
        '(u.created_at, u.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts: cursor.ts, id: cursor.id },
      );
    }

    // `.take()` (not `.limit()`): the one-to-many userRoles join multiplies SQL
    // rows, and `.limit()` caps raw rows — truncating the page to fewer than
    // `limit` users and never producing a next_cursor.
    qb.take(limit + 1);

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].createdAt, data[data.length - 1].id)
      : null;

    return { data, next_cursor, total };
  }

  async profile(id: string) {
    const user = await this.users.findOne({
      where: { id },
      withDeleted: true,
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!user) throw new NotFoundException(`User ${id} not found`);

    const [
      listingCount,
      bookingsAsHost,
      bookingsAsTraveler,
      reportCount,
      revenueRow,
      ratingRow,
      reviewsWritten,
      payoutRows,
      responseRows,
      insuranceRows,
    ] = await Promise.all([
      this.listings.count({ where: { hostId: id } }),
      // b.host_id, not a join through listings: 57 of 109 bookings carry a
      // listing_id matching no listing row, and the join counted a host with
      // 25 bookings as having none. Revenue below and the bookings filter
      // this number links to both read b.host_id.
      this.bookings.count({ where: { hostId: id } }),
      this.bookings.count({ where: { travelerId: id } }),
      this.reports.count({
        where: [{ reporterId: id }, { reportedUserId: id }],
      }),
      // Gross host earnings: completed bookings on this user's listings/properties.
      this.bookings
        .createQueryBuilder('b')
        .select('COALESCE(SUM(b.total_cents), 0)', 'sum')
        .where('b.host_id = :id', { id })
        .andWhere("b.status = 'completed'")
        .getRawOne<{ sum: string }>(),
      // Average rating this user has received as a published review recipient.
      this.reviews
        .createQueryBuilder('r')
        .select('COALESCE(AVG(r.rating), 0)', 'avg')
        .addSelect('COUNT(*)', 'count')
        .where('r.recipient_id = :id', { id })
        .andWhere("r.status = 'published'")
        .getRawOne<{ avg: string; count: string }>(),
      this.reviews.count({ where: { authorId: id } }),
      this.dataSource.query<PayoutRow[]>(
        `SELECT COUNT(*) FILTER (WHERE status = 'paid')::text AS paid_count,
                COALESCE(SUM(amount_cents) FILTER (WHERE status = 'paid'), 0)::text AS paid_cents,
                COUNT(*) FILTER (WHERE status = 'failed')::text AS failed_count,
                (SELECT failure_reason FROM payouts
                  WHERE host_id = $1 AND status = 'failed'
                  ORDER BY requested_at DESC NULLS LAST LIMIT 1) AS last_failure_reason
           FROM payouts WHERE host_id = $1`,
        [id],
      ),
      // Both timestamps are the same `timestamp without time zone`, so the
      // subtraction is zone-safe; no now() is involved. PERCENTILE_CONT skips
      // the NULLs of bookings never answered.
      this.dataSource.query<ResponseRow[]>(
        `SELECT COUNT(*) FILTER (WHERE COALESCE(host_approved_at, host_declined_at) IS NOT NULL)::text AS responded,
                ROUND((PERCENTILE_CONT(0.5) WITHIN GROUP (
                  ORDER BY EXTRACT(EPOCH FROM COALESCE(host_approved_at, host_declined_at) - created_at) / 3600
                ))::numeric, 1)::text AS median_hours,
                COUNT(*) FILTER (WHERE status = 'awaiting_host')::text AS waiting
           FROM bookings WHERE host_id = $1`,
        [id],
      ),
      // The column defaults to 'pending', so a host who never uploaded a
      // document would read as "awaiting review". No document means nothing
      // was submitted: report null for that.
      this.dataSource.query<{ status: string | null }[]>(
        `SELECT insurance_verification_status::text AS status
           FROM business_profiles
          WHERE user_id = $1 AND insurance_document_key IS NOT NULL`,
        [id],
      ),
    ]);

    const roles = (user.userRoles ?? [])
      .map((ur) => ur.role?.name)
      .filter((n): n is string => Boolean(n));
    const reviewCount = Number(ratingRow?.count ?? 0);
    const isDeleted = Boolean(user.deletedAt);

    // `@Exclude()` on the entity does not survive a spread into a plain object,
    // so these have to come off explicitly. ID document data belongs to the
    // verification queue, which has its own endpoint and its own access path.
    const safeUser: Partial<User> = { ...user };
    for (const field of NEVER_SEND) delete safeUser[field];

    return {
      ...safeUser,
      listingCount,
      bookingsAsHost,
      bookingsAsTraveler,
      reportCount,
      totalRevenueCents: Number(revenueRow?.sum ?? 0),
      avgRating:
        reviewCount > 0 ? Number(Number(ratingRow?.avg).toFixed(2)) : null,
      reviewCount,
      reviewsWritten,
      payouts: toPayoutSummary(payoutRows[0]),
      hostResponse: toHostResponse(responseRows[0]),
      insuranceStatus: insuranceRows[0]?.status ?? null,
      roles,
      isHost: roles.includes('host') || listingCount > 0 || bookingsAsHost > 0,
      isTraveler: roles.includes('traveler') || bookingsAsTraveler > 0,
      status: user.erasedAt
        ? 'erased'
        : isDeleted
          ? 'deleted'
          : user.suspended
            ? 'suspended'
            : 'active',
      memberSince: user.createdAt,
    };
  }

  async suspend(
    id: string,
    reason: string,
    adminUserId: string,
    ip: string | null,
  ): Promise<void> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User ${id} not found`);

    // Suspending and revoking sessions have to land together. Both auth
    // strategies re-read `suspended` on every request, so a stale refresh token
    // is harmless *while* the user is suspended — but if the flag were set and
    // the revoke lost, every old session on every device would silently come
    // back the moment an admin unsuspends them.
    const revoked = await this.dataSource.transaction(async (mgr) => {
      await mgr.update(
        User,
        { id },
        { suspended: true, suspendedReason: reason },
      );
      const result = await mgr.update(
        RefreshToken,
        { userId: id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      return result.affected ?? 0;
    });

    // Access tokens die on their own — `JwtStrategy.validate` re-reads
    // `suspended` on every request. Websockets do not: the gateway authorizes
    // once at handshake, so a live socket has to be kicked explicitly.
    // Best-effort on purpose: a realtime hiccup must not fail the suspension,
    // which is the part that actually locks the account.
    try {
      this.realtime.disconnectUser(id, 'Account suspended');
    } catch (err) {
      this.logger.error(
        `Suspended user ${id} but could not disconnect their sockets`,
        err as Error,
      );
    }

    this.logger.log(
      `Suspended user ${id} — revoked ${revoked} refresh token(s)`,
    );

    await this.audit.write({
      adminUserId,
      action: 'admin.user.suspend',
      targetType: 'user',
      targetId: id,
      reason,
      ipAddress: ip ?? undefined,
    });
  }

  async unsuspend(
    id: string,
    adminUserId: string,
    ip: string | null,
  ): Promise<void> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User ${id} not found`);

    await this.users.update({ id }, { suspended: false });
    await this.audit.write({
      adminUserId,
      action: 'admin.user.unsuspend',
      targetType: 'user',
      targetId: id,
      ipAddress: ip ?? undefined,
    });
  }

  async softDeleteUser(
    id: string,
    adminUserId: string,
    ip: string | null,
  ): Promise<void> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`User ${id} not found`);

    await this.users.softDelete({ id });
    await this.audit.write({
      adminUserId,
      action: 'admin.user.delete',
      targetType: 'user',
      targetId: id,
      ipAddress: ip ?? undefined,
    });
  }

  async restoreUser(
    id: string,
    adminUserId: string,
    ip: string | null,
  ): Promise<void> {
    const user = await this.users.findOne({ where: { id }, withDeleted: true });
    if (!user) throw new NotFoundException(`User ${id} not found`);
    if (!user.deletedAt)
      throw new NotFoundException(`User ${id} is not deleted`);
    if (user.erasedAt)
      throw new ConflictException(
        'A permanently deleted account cannot be restored',
      );

    await this.users.restore({ id });
    await this.audit.write({
      adminUserId,
      action: 'admin.user.restore',
      targetType: 'user',
      targetId: id,
      ipAddress: ip ?? undefined,
    });
  }

  /**
   * What a permanent delete would remove and keep, and whether anything still
   * blocks it. Only a suspended account can be deleted from the console, so a
   * live customer can't be wiped with one click.
   */
  async erasurePreview(
    id: string,
  ): Promise<
    ErasurePreview & { eligible: boolean; ineligibleReason: string | null }
  > {
    const user = await this.users.findOne({ where: { id }, withDeleted: true });
    if (!user) throw new NotFoundException(`User ${id} not found`);
    const preview = await this.erasure.preview(id);
    const ineligibleReason = user.erasedAt
      ? 'This account has already been deleted.'
      : !user.suspended
        ? 'Suspend the account before deleting it permanently.'
        : null;
    return {
      ...preview,
      eligible: ineligibleReason === null && preview.blockers.length === 0,
      ineligibleReason,
    };
  }

  /** Permanently deletes a suspended user. See AccountErasureService. */
  async eraseUser(
    id: string,
    reason: string,
    adminUserId: string,
    ip: string | null,
  ): Promise<void> {
    const user = await this.users.findOne({
      where: { id },
      withDeleted: true,
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!user) throw new NotFoundException(`User ${id} not found`);
    if (user.erasedAt)
      throw new ConflictException('This account has already been deleted');
    if (!user.suspended)
      throw new ConflictException(
        'Suspend the account before deleting it permanently',
      );
    // The ops team is managed elsewhere; never wipe an admin from this screen.
    if ((user.userRoles ?? []).some((ur) => ur.role?.name === 'admin'))
      throw new ConflictException('Admin accounts cannot be deleted here');

    // What went, for the audit trail. Counts only: the deletion log already
    // holds the snapshot of who the user was.
    const { deletes, keeps } = await this.erasure.preview(id);
    await this.erasure.erase(id, {
      deletedBy: 'admin',
      deletedByAdminId: adminUserId,
      reason,
    });
    await this.audit.write({
      adminUserId,
      action: 'admin.user.erase',
      targetType: 'user',
      targetId: id,
      reason,
      payload: { deleted: deletes, kept: keeps },
      ipAddress: ip ?? undefined,
    });
  }
}
