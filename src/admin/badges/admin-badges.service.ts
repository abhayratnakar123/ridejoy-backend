import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Badge } from '../../badges/entities/badge.entity';
import { UserBadge } from '../../badges/entities/user-badge.entity';
import { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface BadgeWithCount extends Badge {
  holder_count: string;
}

export interface BadgeHoldersQuery {
  cursor?: string;
  limit?: number;
}

export interface BadgeHolderRow {
  /** The award row itself — "this user holds this badge" — not the user. */
  id: string;
  user_id: string;
  /** Null once the account is gone; the award row outlives it. */
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  awarded_at: Date;
  awarded_by_admin_id: string | null;
  /** Null for an automatic award, and for an admin whose account is gone. */
  awarded_by_admin_email: string | null;
  reason: string | null;
}

export interface UpdateBadgeDto {
  name?: string;
  description?: string;
  icon_url?: string;
}

export interface AwardBadgeDto {
  user_id: string;
  reason?: string;
}

@Injectable()
export class AdminBadgesService {
  constructor(
    @InjectRepository(Badge) private readonly badges: Repository<Badge>,
    @InjectRepository(UserBadge)
    private readonly userBadges: Repository<UserBadge>,
    private readonly audit: AuditLogService,
  ) {}

  async list(): Promise<BadgeWithCount[]> {
    const rows = await this.badges
      .createQueryBuilder('b')
      .leftJoin(UserBadge, 'ub', 'ub.badge_id = b.id')
      .select([
        'b.id AS id',
        'b.code AS code',
        'b.name AS name',
        'b.audience AS audience',
        'b.description AS description',
        'b.icon_url AS icon_url',
        'b.earn_criteria AS earn_criteria',
        // The machine rule, and the only reliable answer to "is this badge
        // admin-award only?". Without it the console inferred that from a null
        // `earn_criteria` — the human prose — and so labelled the two Founder
        // badges, which are awarded automatically on a signup window and hold
        // 169 of the 172 awards on staging, as admin-award only.
        'b.criteria AS criteria',
        'b.sort_order AS sort_order',
        'b.is_active AS is_active',
        'b.created_at AS created_at',
        'b.updated_at AS updated_at',
        'COUNT(ub.id) AS holder_count',
      ])
      .groupBy('b.id')
      .orderBy('b.sort_order', 'ASC')
      .addOrderBy('b.name', 'ASC')
      .getRawMany<BadgeWithCount>();

    return rows;
  }

  /**
   * Who holds a badge. `revoke` already took a `userId`, so the console could
   * take a badge away from someone it gave an admin no way to find.
   *
   * Paged because the catalog is lopsided: 64 of 69 badges have no holders at
   * all and Founder (Host) alone has 100.
   */
  async holders(
    badgeId: string,
    q: BadgeHoldersQuery,
  ): Promise<{
    data: BadgeHolderRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const badge = await this.badges.findOne({ where: { id: badgeId } });
    if (!badge) throw new NotFoundException(`Badge ${badgeId} not found`);

    const limit = q.limit ?? 50;

    const qb = this.userBadges
      .createQueryBuilder('ub')
      // LEFT, not INNER: 47 of the 172 awards on staging belong to users whose
      // row is gone. An inner join would silently drop them and leave this list
      // disagreeing with the holder count that sent the admin here, which
      // counts award rows.
      .leftJoin(User, 'u', 'u.id = ub.user_id')
      .leftJoin(User, 'a', 'a.id = ub.awarded_by_admin_id')
      .select([
        'ub.id AS id',
        'ub.user_id AS user_id',
        'u.email AS email',
        'u.first_name AS first_name',
        'u.last_name AS last_name',
        'ub.awarded_at AS awarded_at',
        'ub.awarded_by_admin_id AS awarded_by_admin_id',
        'a.email AS awarded_by_admin_email',
        'ub.reason AS reason',
      ])
      .where('ub.badge_id = :badgeId', { badgeId })
      .orderBy('ub.awarded_at', 'DESC')
      .addOrderBy('ub.id', 'DESC')
      .limit(limit + 1);

    // Counted before the cursor clause so it holds steady while paging.
    const total = await qb.clone().getCount();

    if (q.cursor) {
      const decoded = decodeCursor(q.cursor);
      const ts = decoded?.ts;
      const id = decoded?.id;
      qb.andWhere(
        '(ub.awarded_at, ub.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts, id },
      );
    }

    const rows = await qb.getRawMany<BadgeHolderRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? encodeCursor(data[data.length - 1].awarded_at, data[data.length - 1].id)
      : null;

    return { data, next_cursor, total };
  }

  async update(
    id: string,
    dto: UpdateBadgeDto,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<Badge> {
    const badge = await this.badges.findOne({ where: { id } });
    if (!badge) throw new NotFoundException(`Badge ${id} not found`);

    const updates: Partial<Badge> = {};
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.description !== undefined) updates.description = dto.description;
    if (dto.icon_url !== undefined) updates.iconUrl = dto.icon_url;

    await this.badges.update({ id }, updates);
    await this.audit.write({
      adminUserId,
      action: 'admin.badge.update',
      targetType: 'badge',
      targetId: id,
      payload: dto,
      ipAddress: ipAddress ?? undefined,
    });

    return (await this.badges.findOne({ where: { id } })) as Badge;
  }

  async award(
    badgeId: string,
    dto: AwardBadgeDto,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<UserBadge> {
    const badge = await this.badges.findOne({ where: { id: badgeId } });
    if (!badge) throw new NotFoundException(`Badge ${badgeId} not found`);

    const existing = await this.userBadges.findOne({
      where: { userId: dto.user_id, badgeId },
    });
    if (existing)
      throw new ConflictException(`User already holds badge ${badgeId}`);

    const ub = this.userBadges.create({
      userId: dto.user_id,
      badgeId,
      awardedByAdminId: adminUserId,
      reason: dto.reason ?? null,
    });
    const saved = await this.userBadges.save(ub);

    await this.audit.write({
      adminUserId,
      action: 'admin.badge.award',
      targetType: 'badge',
      targetId: badgeId,
      payload: { user_id: dto.user_id },
      reason: dto.reason,
      ipAddress: ipAddress ?? undefined,
    });

    return saved;
  }

  async revoke(
    badgeId: string,
    userId: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const ub = await this.userBadges.findOne({ where: { userId, badgeId } });
    if (!ub)
      throw new NotFoundException(
        `User ${userId} does not hold badge ${badgeId}`,
      );

    await this.userBadges.delete({ id: ub.id });

    await this.audit.write({
      adminUserId,
      action: 'admin.badge.revoke',
      targetType: 'badge',
      targetId: badgeId,
      payload: { user_id: userId },
      ipAddress: ipAddress ?? undefined,
    });
  }
}
