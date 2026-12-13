import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, QueryFailedError, Repository } from 'typeorm';
import { Badge } from './entities/badge.entity';
import { UserBadge } from './entities/user-badge.entity';
import { Review } from '../reviews/entities/review.entity';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { PushService } from '../services/push/push.service';
import { BadgeCriteria, EVALUATABLE_KINDS } from './badge-criteria';

/** Progress of one user against one badge's criteria. */
export interface BadgeProgress {
  current: number;
  target: number;
  earned: boolean;
}

export interface UserBadgeView {
  code: string | null;
  name: string;
  description: string | null;
  iconUrl: string | null;
  /** Human-readable earning rule, e.g. "Guests from 5 unique states". */
  earnCriteria: string | null;
  audience: string;
  earned: boolean;
  awardedAt: Date | null;
  /** Progress toward earning; null for admin-award-only / not-yet-evaluable badges. */
  progress: BadgeProgress | null;
}

/**
 * The badge earning engine. It reads existing domain tables (reviews, bookings,
 * properties) directly, so every evaluation is idempotent and safe to re-run —
 * award races are absorbed by the `user_badges` unique constraint, and a full
 * recompute per user is cheap enough to call from event hooks and backfills.
 *
 * Extending: add a `case` to {@link evaluate} for a new criteria `kind` and
 * list it in {@link EVALUATABLE_KINDS}. Nothing else changes.
 */
@Injectable()
export class BadgesService {
  private readonly logger = new Logger(BadgesService.name);

  constructor(
    @InjectRepository(Badge) private readonly badges: Repository<Badge>,
    @InjectRepository(UserBadge)
    private readonly userBadges: Repository<UserBadge>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly push: PushService,
  ) {}

  /**
   * Recompute every active, auto-evaluable badge for one user and award any that
   * are newly earned. Never throws for evaluation issues — callers hook this off
   * review/booking flows and a badge hiccup must not break those. Returns the
   * badges awarded on this pass.
   */
  async evaluateForUser(userId: string): Promise<Badge[]> {
    const active = await this.badges.find({ where: { isActive: true } });
    const [held, audiences] = await Promise.all([
      this.userBadges
        .find({ where: { userId } })
        .then((rows) => new Set(rows.map((b) => b.badgeId))),
      this.audiencesFor(userId),
    ]);

    const newlyAwarded: Badge[] = [];
    for (const badge of active) {
      if (held.has(badge.id)) continue;
      if (badge.audience !== 'both' && !audiences.has(badge.audience)) {
        continue;
      }
      if (!badge.criteria || !EVALUATABLE_KINDS.has(badge.criteria.kind)) {
        continue;
      }
      try {
        const progress = await this.evaluate(userId, badge.criteria);
        if (progress.earned && (await this.award(userId, badge.id))) {
          newlyAwarded.push(badge);
        }
      } catch (err) {
        this.logger.error(
          `Badge "${badge.code ?? badge.name}" evaluation failed for user ${userId}: ${
            (err as Error).message
          }`,
        );
      }
    }

    if (newlyAwarded.length) {
      this.logger.log(
        `Awarded ${newlyAwarded.length} badge(s) to user ${userId}: ${newlyAwarded
          .map((b) => b.code ?? b.name)
          .join(', ')}`,
      );
      await this.notifyAwarded(userId, newlyAwarded);
    }
    return newlyAwarded;
  }

  /**
   * "You earned a badge" push — one combined message per evaluation pass so a
   * backfill that awards several badges doesn't spam the device. Best-effort:
   * a push failure must never fail the award flow that triggered it.
   */
  private async notifyAwarded(userId: string, badges: Badge[]): Promise<void> {
    try {
      const codes = badges
        .map((b) => b.code)
        .filter((c): c is string => Boolean(c))
        .join(',');
      await this.push.sendToUser(userId, {
        title:
          badges.length === 1
            ? 'You earned a badge! 🏅'
            : `You earned ${badges.length} badges! 🏅`,
        body:
          badges.length === 1
            ? `"${badges[0].name}" has been added to your profile.`
            : `${badges.map((b) => `"${b.name}"`).join(', ')} have been added to your profile.`,
        data: { type: 'badge_earned', badgeCodes: codes },
      });
    } catch (err) {
      this.logger.warn(
        `Badge push failed for user ${userId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Catalog + this user's progress/ownership. Powers the profile badge screen.
   *
   * `opts.audience` scopes the list to one side of a dual-role account, for the
   * app's traveler/host profile switch: pass the mode the user is currently in
   * and only that mode's badges come back. `audience: 'both'` badges are always
   * included — they belong to whichever profile is on screen. Unlike the
   * role-based filter below, this one also hides *earned* badges from the other
   * mode, because a mode-scoped screen showing host trophies in traveler mode
   * is exactly what the switch is meant to prevent. Omit it for the combined
   * list (the pre-switch behaviour).
   */
  async listForUser(
    userId: string,
    opts: { earnedOnly?: boolean; audience?: 'traveler' | 'host' } = {},
  ): Promise<UserBadgeView[]> {
    const [catalog, owned, audiences] = await Promise.all([
      this.badges.find({
        where: {
          isActive: true,
          ...(opts.audience ? { audience: In([opts.audience, 'both']) } : {}),
        },
        order: { audience: 'ASC', sortOrder: 'ASC', name: 'ASC' },
      }),
      this.userBadges.find({ where: { userId } }),
      this.audiencesFor(userId),
    ]);
    const ownedById = new Map(owned.map((ub) => [ub.badgeId, ub]));

    const views: UserBadgeView[] = [];
    for (const badge of catalog) {
      const held = ownedById.get(badge.id);
      const earned = Boolean(held);
      if (opts.earnedOnly && !earned) continue;
      // Unearned badges for the other audience don't belong on this user's
      // screen (a pure traveler shouldn't see host-only goals). Earned ones
      // always show — they were legitimately awarded at the time.
      if (
        !earned &&
        badge.audience !== 'both' &&
        !audiences.has(badge.audience)
      ) {
        continue;
      }

      let progress: BadgeProgress | null = null;
      if (badge.criteria && EVALUATABLE_KINDS.has(badge.criteria.kind)) {
        try {
          progress = earned
            ? null
            : await this.evaluate(userId, badge.criteria);
        } catch {
          progress = null;
        }
      }

      views.push({
        code: badge.code,
        name: badge.name,
        description: badge.description,
        iconUrl: badge.iconUrl,
        earnCriteria: badge.earnCriteria,
        audience: badge.audience,
        earned,
        awardedAt: held?.awardedAt ?? null,
        progress,
      });
    }
    return views;
  }

  // ─── Audience resolution ───────────────────────────────────────────────────

  /**
   * Which badge audiences this user belongs to, from their roles:
   * host / both / co-host → 'host'; traveler / both → 'traveler'. A user with
   * no matching roles defaults to 'traveler' so early accounts (and legacy
   * rows without roles) still earn the traveler-side badges.
   */
  private async audiencesFor(
    userId: string,
  ): Promise<Set<'traveler' | 'host'>> {
    const rows = await this.users
      .createQueryBuilder('u')
      .innerJoin('user_roles', 'ur', 'ur.user_id = u.id')
      .innerJoin('roles', 'r', 'r.id = ur.role_id')
      .where('u.id = :userId', { userId })
      .select('r.name', 'name')
      .getRawMany<{ name: string }>();

    const roles = new Set(rows.map((r) => r.name));
    const audiences = new Set<'traveler' | 'host'>();
    if (roles.has('traveler') || roles.has('both')) audiences.add('traveler');
    if (
      roles.has('host') ||
      roles.has('both') ||
      roles.has('co-host') ||
      roles.has('cohost')
    ) {
      audiences.add('host');
    }
    if (audiences.size === 0) audiences.add('traveler');
    return audiences;
  }

  // ─── Award (idempotent) ────────────────────────────────────────────────────

  /** Insert the user↔badge row; returns false if they already held it (race-safe). */
  private async award(userId: string, badgeId: string): Promise<boolean> {
    try {
      await this.userBadges.insert({
        userId,
        badgeId,
        reason: 'Automatically earned',
      });
      return true;
    } catch (err) {
      // Unique(userId, badgeId) violation → concurrent award; treat as no-op.
      if (err instanceof QueryFailedError) return false;
      throw err;
    }
  }

  // ─── Evaluator strategies ──────────────────────────────────────────────────

  private async evaluate(
    userId: string,
    criteria: BadgeCriteria,
  ): Promise<BadgeProgress> {
    switch (criteria.kind) {
      case 'review_count': {
        const current = await this.reviews.count({
          where: { authorId: userId, status: 'published' },
        });
        return this.threshold(current, criteria.threshold);
      }

      case 'unique_states': {
        const row = await this.bookings
          .createQueryBuilder('b')
          .innerJoin(Property, 'p', 'p.id = b.property_id')
          .where('b.traveler_id = :userId', { userId })
          .andWhere('b.status = :status', { status: BookingStatus.completed })
          .andWhere('p.state IS NOT NULL')
          .select('COUNT(DISTINCT p.state)', 'count')
          .getRawOne<{ count: string }>();
        return this.threshold(Number(row?.count ?? 0), criteria.threshold);
      }

      case 'unique_guest_states': {
        // Host side: distinct home states of travelers welcomed across
        // completed bookings on the host's properties.
        const row = await this.bookings
          .createQueryBuilder('b')
          .innerJoin(User, 'u', 'u.id = b.traveler_id')
          .where('b.host_id = :userId', { userId })
          .andWhere('b.status = :status', { status: BookingStatus.completed })
          .andWhere('u.location_state IS NOT NULL')
          .select('COUNT(DISTINCT u.location_state)', 'count')
          .getRawOne<{ count: string }>();
        return this.threshold(Number(row?.count ?? 0), criteria.threshold);
      }

      case 'weekend_stays': {
        // Check-in on Saturday (6) or Sunday (0). check_in_date is a DATE column.
        const current = await this.bookings
          .createQueryBuilder('b')
          .where('b.traveler_id = :userId', { userId })
          .andWhere('b.status = :status', { status: BookingStatus.completed })
          .andWhere('b.check_in_date IS NOT NULL')
          .andWhere('EXTRACT(DOW FROM b.check_in_date) IN (0, 6)')
          .getCount();
        return this.threshold(current, criteria.threshold);
      }

      case 'received_rating_average': {
        const qb = this.reviews
          .createQueryBuilder('r')
          .where('r.recipient_id = :userId', { userId })
          .andWhere("r.status = 'published'");
        if (criteria.windowMonths) {
          const since = new Date();
          since.setMonth(since.getMonth() - criteria.windowMonths);
          qb.andWhere('r.created_at >= :since', { since });
        }
        const row = await qb
          .select('COUNT(*)', 'count')
          .addSelect('COALESCE(AVG(r.rating), 0)', 'avg')
          .getRawOne<{ count: string; avg: string }>();
        const count = Number(row?.count ?? 0);
        const avg = Math.round(Number(row?.avg ?? 0) * 10) / 10;
        return {
          current: avg,
          target: criteria.threshold,
          earned: count >= criteria.minRatings && avg >= criteria.threshold,
        };
      }

      case 'account_age_years': {
        const user = await this.users.findOne({
          where: { id: userId },
          select: { id: true, createdAt: true },
        });
        if (!user)
          return { current: 0, target: criteria.threshold, earned: false };
        const created = new Date(user.createdAt);
        const now = new Date();
        let years = now.getFullYear() - created.getFullYear();
        const anniversaryThisYear = new Date(created);
        anniversaryThisYear.setFullYear(created.getFullYear() + years);
        if (now < anniversaryThisYear) years -= 1;
        return this.threshold(Math.max(0, years), criteria.threshold);
      }

      case 'signup_window': {
        const user = await this.users.findOne({
          where: { id: userId },
          select: { id: true, createdAt: true },
        });
        const earned = Boolean(
          user &&
          (criteria.endsAt === null ||
            new Date(user.createdAt) <= new Date(criteria.endsAt)),
        );
        return { current: earned ? 1 : 0, target: 1, earned };
      }

      default:
        // Not-yet-evaluable kinds are filtered out before we get here.
        return { current: 0, target: 0, earned: false };
    }
  }

  private threshold(current: number, target: number): BadgeProgress {
    return { current, target, earned: current >= target };
  }
}
