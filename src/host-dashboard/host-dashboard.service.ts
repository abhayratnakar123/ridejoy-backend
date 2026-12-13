import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, MoreThanOrEqual, Repository } from 'typeorm';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { BookingsService } from '../bookings/bookings.service';
import { Property } from '../modules/properties/entities/property.entity';
import { PropertyMedia } from '../modules/properties/entities/property-media.entity';
import { PayoutsService } from '../modules/payouts/payouts.service';
import { PlatformSettingsService } from '../settings/platform-settings.service';
import { TravelerFavorite } from '../modules/traveler-favorites/entities/traveler-favorite.entity';
import { Review } from '../reviews/entities/review.entity';
import { Badge } from '../badges/entities/badge.entity';
import { UserBadge } from '../badges/entities/user-badge.entity';
import { User } from '../users/entities/user.entity';
import { AnalyticsService } from '../analytics/analytics.service';
import { getAmenityLabelMap } from '../modules/properties/listing-config.constants';
import { HostDashboardResponseDto } from './dto/host-dashboard-response.dto';
import { HostHomeResponseDto, HomeStayDto } from './dto/host-home-response.dto';
import type { BookingResponseDto } from '../bookings/dto/booking-response.dto';

/** A booking trimmed to what the dashboard shows. */
export function homeStay(b: BookingResponseDto): HomeStayDto {
  const t = b.traveler;
  const first = t?.preferredName?.trim() || t?.firstName?.trim() || '';
  const lastInitial = t?.lastName?.trim() ? `${t.lastName.trim()[0]}.` : '';
  const horseNames = (b.horses ?? [])
    .map((h) => h.name?.trim())
    .filter((n): n is string => Boolean(n));
  return {
    bookingId: b.id,
    status: b.status,
    riderName: [first, lastInitial].filter(Boolean).join(' ') || null,
    riderPhotoUrl: t?.profilePhotoUrl ?? null,
    horseNames,
    horseCount: Math.max(b.horseCount ?? 0, horseNames.length),
    guestCount: b.guestCount ?? 1,
    listingTitle: b.property?.title ?? null,
    checkInDate: b.checkInDate,
    checkOutDate: b.checkOutDate,
    nights: b.pricing?.nights ?? 0,
    isDayUse: b.isDayUse,
    respondBy: b.hostResponseDeadline ?? null,
  };
}

const TARGET_PHOTOS = 20;
/** RideJoy's standard: every listing should have at least this many photos. */
export const MIN_LISTING_PHOTOS = 5;
const OCCUPANCY_FACTOR = 0.6; // heuristic for "potential monthly earnings"
const RADAR_WINDOW_DAYS = 30; // look-back window for Opportunity Radar demand
const RADAR_TOP_N = 20; // top searched amenities shown on the radar (= the query's LIMIT 20)

/**
 * Amenity toggle keys a property offers. The amenities jsonb nests toggles
 * under section objects (e.g. amenities_entire_house.campfireArea,
 * accessibility.accessibility_features.stepFreeEntrance), and the shape varies
 * by listing category — so collect every leaf key set truthy at any depth.
 */
function offeredAmenityKeys(amenities: unknown): string[] {
  const out: string[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(
      node as Record<string, unknown>,
    )) {
      if (value === true || value === 'true') out.push(key);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(amenities);
  return out;
}

@Injectable()
export class HostDashboardService {
  constructor(
    private readonly bookingsService: BookingsService,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(PropertyMedia)
    private readonly media: Repository<PropertyMedia>,
    private readonly payoutsService: PayoutsService,
    private readonly platformSettings: PlatformSettingsService,
    @InjectRepository(TravelerFavorite)
    private readonly favorites: Repository<TravelerFavorite>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Badge) private readonly badges: Repository<Badge>,
    @InjectRepository(UserBadge)
    private readonly userBadges: Repository<UserBadge>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly analytics: AnalyticsService,
  ) {}

  /**
   * The website's host home page: a warm hello, what's left before the host
   * can take bookings, today's comings and goings, requests, the latest kind
   * words, milestones and a quiet earnings line. One call.
   */
  async getHome(hostId: string): Promise<HostHomeResponseDto> {
    const props = await this.properties.find({ where: { ownerId: hostId } });
    const propertyIds = props.map((p) => p.id);
    const today = new Date().toISOString().slice(0, 10);

    const [user, stays, earnings, journey, photoCounts, cover, farmRows, reviewRows, milestoneRows] =
      await Promise.all([
        this.users.findOne({ where: { id: hostId } }),
        this.bookingsService.getHostDashboardStays(hostId),
        this.buildEarnings(hostId, props),
        this.buildJourney(hostId),
        propertyIds.length ? this.photoCountsByProperty(propertyIds) : Promise.resolve(new Map<string, number>()),
        propertyIds.length
          ? this.media.query(
              `SELECT m.url
                 FROM property_media m
                 JOIN properties p ON p.id = m.property_id
                WHERE p.owner_id = $1 AND m.media_type = 'photo'
                ORDER BY (p.status = 'active') DESC, m.is_cover DESC, m.display_order ASC, m.created_at ASC
                LIMIT 1`,
              [hostId],
            )
          : Promise.resolve(null),
        this.bookings.query(`SELECT business_name FROM business_hosts WHERE user_id = $1 LIMIT 1`, [hostId]),
        this.reviews.query(
          `SELECT r.rating, r.text, r.created_at, u.first_name, u.preferred_name, p.title
             FROM reviews r
             LEFT JOIN users u ON u.id = r.author_id
             LEFT JOIN properties p ON p.id = r.property_id
            WHERE r.recipient_id = $1 AND r.status = 'published'
              AND r.rating >= 4 AND COALESCE(TRIM(r.text), '') <> ''
            ORDER BY r.created_at DESC
            LIMIT 1`,
          [hostId],
        ),
        this.bookings.query(
          `SELECT COALESCE(SUM(b.horse_count), 0) AS horses,
                  COUNT(DISTINCT b.traveler_id) AS riders,
                  COUNT(DISTINCT NULLIF(TRIM(u.address_state), '')) AS states
             FROM bookings b
             LEFT JOIN users u ON u.id = b.traveler_id
            WHERE b.host_id = $1
              AND (b.status = 'completed' OR (b.status = 'confirmed' AND b.check_in_date <= $2::date))`,
          [hostId, today],
        ),
      ]);

    const listed = props.filter((p) => p.status !== 'inactive');
    const review = reviewRows?.[0] as
      | { rating: number; text: string; created_at: Date; first_name: string | null; preferred_name: string | null; title: string | null }
      | undefined;
    const m = milestoneRows?.[0] as { horses: string; riders: string; states: string } | undefined;
    const idStatus = user?.idVerified ? 'done' : user?.idDocumentFrontUrl ? 'in_review' : 'todo';
    const payouts =
      user?.stripeConnectStatus === 'enabled'
        ? 'done'
        : user?.stripeConnectAccountId
          ? 'started'
          : 'todo';

    return {
      firstName: user?.preferredName?.trim() || user?.firstName || null,
      farmName: (farmRows?.[0] as { business_name?: string } | undefined)?.business_name?.trim() || null,
      farmPhotoUrl: (cover as { url?: string }[] | null)?.[0]?.url ?? null,
      city: user?.addressCity ?? null,
      state: user?.addressState ?? null,
      latitude: user?.addressLatitude != null ? Number(user.addressLatitude) : null,
      longitude: user?.addressLongitude != null ? Number(user.addressLongitude) : null,
      setup: {
        hasListing: props.length > 0,
        hasLiveListing: props.some((p) => p.status === 'active'),
        hasProfilePhoto: Boolean(user?.profilePhotoUrl),
        id: idStatus,
        payouts,
      },
      arrivingToday: stays.arrivingToday.map(homeStay),
      leavingToday: stays.leavingToday.map(homeStay),
      stayingNow: stays.stayingNow,
      upcoming: stays.upcoming.map(homeStay),
      requests: stays.requests.map(homeStay),
      latestReview: review
        ? {
            rating: Number(review.rating),
            text: review.text.trim(),
            authorName: review.preferred_name?.trim() || review.first_name || null,
            listingTitle: review.title ?? null,
            createdAt: new Date(review.created_at).toISOString(),
          }
        : null,
      milestones: {
        horsesWelcomed: Number(m?.horses ?? 0),
        ridersHosted: Number(m?.riders ?? 0),
        statesFrom: Number(m?.states ?? 0),
        nextBadge: journey.find((j) => !j.achieved)?.name ?? null,
      },
      earnings: {
        earnedThisMonthCents: earnings.earnedThisMonthCents,
        pendingCents: earnings.pendingCents,
        lifetimeEarningsCents: earnings.lifetimeEarningsCents,
      },
      listings: {
        live: props.filter((p) => p.status === 'active').length,
        drafts: props.filter((p) => p.status === 'draft').length,
        missingPhotos: listed.filter((p) => (photoCounts.get(p.id) ?? 0) < MIN_LISTING_PHOTOS).length,
      },
    };
  }

  /**
   * Earnings for the website: the last 12 months (net of the host fee, same
   * basis as the payout balance: completed stays by check-out month, plus
   * cancellation money the host kept once those dates have passed) and the
   * most recent stays with what each paid the host.
   */
  async getEarnings(hostId: string): Promise<{
    hostFeePercent: number;
    months: { month: string; cents: number; stays: number }[];
    recentStays: {
      bookingId: string;
      riderName: string | null;
      listingTitle: string | null;
      checkOutDate: string | null;
      payoutCents: number;
      cancelled: boolean;
    }[];
  }> {
    const fees = await this.platformSettings.getFees();
    const net = (cents: number) => cents - Math.round(cents * (fees.hostServiceFeePercent / 100));
    const [monthRows, stayRows] = await Promise.all([
      this.bookings.query(
        `SELECT to_char(date_trunc('month', COALESCE(b.check_out_date, b.check_in_date)), 'YYYY-MM') AS month,
                SUM(CASE WHEN b.status = 'completed' THEN b.base_amount_cents ELSE b.host_retained_cents END) AS cents,
                COUNT(*) FILTER (WHERE b.status = 'completed') AS stays
           FROM bookings b
          WHERE b.host_id = $1
            AND COALESCE(b.check_out_date, b.check_in_date) >= date_trunc('month', CURRENT_DATE) - interval '11 months'
            AND (b.status = 'completed'
                 OR (b.status = 'cancelled' AND b.host_retained_cents > 0 AND b.check_out_date < CURRENT_DATE))
          GROUP BY 1`,
        [hostId],
      ),
      this.bookings.query(
        `SELECT b.id, b.status, b.base_amount_cents, b.host_retained_cents,
                COALESCE(b.check_out_date, b.check_in_date)::text AS check_out_date,
                u.first_name, u.preferred_name, u.last_name, p.title
           FROM bookings b
           LEFT JOIN users u ON u.id = b.traveler_id
           LEFT JOIN properties p ON p.id = b.property_id
          WHERE b.host_id = $1
            AND (b.status = 'completed'
                 OR (b.status = 'cancelled' AND b.host_retained_cents > 0 AND b.check_out_date < CURRENT_DATE))
          ORDER BY COALESCE(b.check_out_date, b.check_in_date) DESC
          LIMIT 15`,
        [hostId],
      ),
    ]);

    const byMonth = new Map<string, { cents: number; stays: number }>(
      (monthRows as { month: string; cents: string; stays: string }[]).map((r) => [
        r.month,
        { cents: net(Number(r.cents)), stays: Number(r.stays) },
      ]),
    );
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
      const key = d.toISOString().slice(0, 7);
      return { month: key, ...(byMonth.get(key) ?? { cents: 0, stays: 0 }) };
    });

    return {
      hostFeePercent: fees.hostServiceFeePercent,
      months,
      recentStays: (
        stayRows as {
          id: string;
          status: string;
          base_amount_cents: number;
          host_retained_cents: number;
          check_out_date: string | null;
          first_name: string | null;
          preferred_name: string | null;
          last_name: string | null;
          title: string | null;
        }[]
      ).map((r) => {
        const first = r.preferred_name?.trim() || r.first_name?.trim() || '';
        const initial = r.last_name?.trim() ? `${r.last_name.trim()[0]}.` : '';
        const cancelled = r.status === 'cancelled';
        return {
          bookingId: r.id,
          riderName: [first, initial].filter(Boolean).join(' ') || null,
          listingTitle: r.title,
          checkOutDate: r.check_out_date,
          payoutCents: net(Number(cancelled ? r.host_retained_cents : r.base_amount_cents)),
          cancelled,
        };
      }),
    };
  }

  /**
   * Listings with fewer than MIN_LISTING_PHOTOS photos and how many each still
   * needs, emptiest first, for the app's one-tap "Quick photos" screen.
   * Paused (inactive) listings are left out.
   */
  async getPhotoGaps(hostId: string): Promise<
    { propertyId: string; title: string; status: string; photoCount: number; needed: number; coverUrl: string | null }[]
  > {
    const rows: { id: string; title: string | null; status: string; photos: string; cover: string | null }[] =
      await this.properties.query(
        `SELECT p.id, p.title, p.status,
                COUNT(m.id) FILTER (WHERE m.media_type = 'photo') AS photos,
                (SELECT m2.url FROM property_media m2
                  WHERE m2.property_id = p.id AND m2.media_type = 'photo'
                  ORDER BY m2.is_cover DESC, m2.display_order ASC LIMIT 1) AS cover
           FROM properties p
           LEFT JOIN property_media m ON m.property_id = p.id
          WHERE p.owner_id = $1 AND p.status <> 'inactive'
          GROUP BY p.id
         HAVING COUNT(m.id) FILTER (WHERE m.media_type = 'photo') < $2
          ORDER BY COUNT(m.id) FILTER (WHERE m.media_type = 'photo') ASC, p.created_at DESC
          LIMIT 100`,
        [hostId, MIN_LISTING_PHOTOS],
      );
    return rows.map((r) => {
      const photoCount = Number(r.photos);
      return {
        propertyId: r.id,
        title: r.title?.trim() || 'Untitled listing',
        status: r.status,
        photoCount,
        needed: MIN_LISTING_PHOTOS - photoCount,
        coverUrl: r.cover,
      };
    });
  }

  async getDashboard(hostId: string): Promise<HostDashboardResponseDto> {
    const props = await this.properties.find({ where: { ownerId: hostId } });
    const propertyIds = props.map((p) => p.id);

    const [
      user,
      arrivals,
      earnings,
      visibility,
      hostScore,
      journey,
      nextStep,
      tomorrow,
      opportunityRadar,
    ] = await Promise.all([
      this.users.findOne({ where: { id: hostId } }),
      this.bookingsService.getHostGuestStatus(hostId),
      this.buildEarnings(hostId, props),
      this.buildVisibility(hostId, propertyIds),
      this.buildHostScore(hostId, props),
      this.buildJourney(hostId),
      this.buildNextStep(propertyIds),
      this.buildTomorrowPreview(hostId),
      this.buildOpportunityRadar(props),
    ]);

    return {
      host: { id: hostId, firstName: user?.firstName ?? null },
      todaysArrivals: arrivals.arriving,
      arrivalsCount: arrivals.arriving.length,
      tomorrowPreview: tomorrow,
      earnings,
      opportunityRadar,
      recommendedNextStep: nextStep,
      visibilityThisWeek: visibility,
      hostScore,
      journey,
    };
  }

  // §2 — earnings from completed bookings, on the same basis as
  // GET /host/payouts/balance (net of the host service fee). The payouts table
  // only records withdrawals, so it reads 0 for a host who hasn't withdrawn.
  private async buildEarnings(hostId: string, props: Property[]) {
    const now = new Date();
    const firstOfMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    )
      .toISOString()
      .slice(0, 10);

    const [balance, monthRow, fees] = await Promise.all([
      this.payoutsService.getBalance(hostId),
      this.bookings
        .createQueryBuilder('b')
        .select('COALESCE(SUM(b.base_amount_cents), 0)', 'cents')
        .where('b.hostId = :hostId', { hostId })
        .andWhere('b.status = :status', { status: BookingStatus.completed })
        .andWhere('b.check_out_date >= :firstOfMonth', { firstOfMonth })
        .getRawOne<{ cents: string }>(),
      this.platformSettings.getFees(),
    ]);

    const monthGrossCents = parseInt(monthRow?.cents ?? '0', 10);
    const earnedThisMonthCents =
      monthGrossCents -
      Math.round(monthGrossCents * (fees.hostServiceFeePercent / 100));
    const lifetimeEarningsCents = balance.totalEarnedCents;
    const pendingCents = balance.availableBalanceCents;

    // Heuristic potential: base price × 30 nights × occupancy factor
    const potentialMonthlyCents = Math.round(
      props
        .filter((p) => p.status === 'active' && p.basePrice)
        .reduce((acc, p) => acc + (p.basePrice ?? 0) * 100, 0) *
        30 *
        OCCUPANCY_FACTOR,
    );

    return {
      earnedThisMonthCents,
      pendingCents,
      lifetimeEarningsCents,
      potentialMonthlyCents,
      currency: 'usd',
    };
  }

  // §3 — Opportunity Radar: what travelers search for near the host, and how
  // much of that demand the host's listings already satisfy.
  private async buildOpportunityRadar(props: Property[]) {
    const activeProps = props.filter((p) => p.status === 'active');

    // "Near you" = the states, cities and coordinates of the host's active
    // listings — a search matches on whichever location filter it used.
    const distinct = (vals: (string | null | undefined)[]) => [
      ...new Set(vals.map((v) => v?.trim()).filter((v): v is string => !!v)),
    ];
    const states = distinct(activeProps.map((p) => p.state));
    const cities = distinct(activeProps.map((p) => p.city));
    const points = activeProps
      .filter((p) => p.latitude != null && p.longitude != null)
      .map((p) => ({ lat: Number(p.latitude), lng: Number(p.longitude) }));

    // Amenities the host already offers, across all active listings (lowercased
    // for case-insensitive matching against searched keys).
    const offered = new Set<string>();
    for (const p of activeProps) {
      for (const key of offeredAmenityKeys(p.amenities)) {
        offered.add(key.toLowerCase());
      }
    }

    const since = new Date(Date.now() - RADAR_WINDOW_DAYS * 86400000);
    const counts = await this.analytics.searchedAmenityCounts(
      { states, cities, points },
      since,
    );

    const totalDemand = counts.reduce((acc, c) => acc + c.count, 0);
    if (totalDemand === 0) {
      // No nearby amenity searches yet — tell the client to show the empty
      // state rather than a misleading 0% match.
      return {
        topSearches: [],
        searchMatchPct: 0,
        potentialExposurePct: 0,
        dataPending: true,
      };
    }

    const labels = getAmenityLabelMap();
    const topSearches = counts.slice(0, RADAR_TOP_N).map((c) => ({
      amenity: labels[c.amenity] ?? c.amenity,
      searches: c.count,
      hasIt: offered.has(c.amenity.toLowerCase()),
    }));

    // Match % = share of nearby amenity-search demand the host already covers.
    const coveredDemand = counts
      .filter((c) => offered.has(c.amenity.toLowerCase()))
      .reduce((acc, c) => acc + c.count, 0);
    const searchMatchPct = Math.round((coveredDemand / totalDemand) * 100);

    return {
      topSearches,
      searchMatchPct,
      // Exposure a host could unlock by adding the missing in-demand amenities.
      potentialExposurePct: 100 - searchMatchPct,
      dataPending: false,
    };
  }

  // §5 — views (user_events) + saves (favorites) are real; inquiries stubbed
  private async buildVisibility(hostId: string, propertyIds: string[]) {
    if (propertyIds.length === 0) {
      return {
        profileViews: 0,
        saves: 0,
        inquiries: 0,
        deltaPct: 0,
        viewsTrackingPending: false,
      };
    }
    const now = Date.now();
    const weekAgo = new Date(now - 7 * 86400000);
    const twoWeeksAgo = new Date(now - 14 * 86400000);

    const [savesThisWeek, savesLastWeek, viewsThisWeek, viewsLastWeek] =
      await Promise.all([
        this.favorites.count({
          where: {
            propertyId: In(propertyIds),
            createdAt: MoreThanOrEqual(weekAgo),
          },
        }),
        this.favorites.count({
          where: {
            propertyId: In(propertyIds),
            createdAt: Between(twoWeeksAgo, weekAgo),
          },
        }),
        this.analytics.countOwnerViews(hostId, weekAgo),
        this.analytics.countOwnerViews(hostId, twoWeeksAgo, weekAgo),
      ]);

    // Week-over-week visibility change across views + saves combined.
    const thisWeek = viewsThisWeek + savesThisWeek;
    const lastWeek = viewsLastWeek + savesLastWeek;
    const deltaPct =
      lastWeek === 0
        ? thisWeek > 0
          ? 100
          : 0
        : Math.round(((thisWeek - lastWeek) / lastWeek) * 100);

    return {
      profileViews: viewsThisWeek,
      saves: savesThisWeek,
      inquiries: 0, // stubbed until messaging exists
      deltaPct,
      viewsTrackingPending: false,
    };
  }

  // §6 — host score from listing completeness + review average
  private async buildHostScore(hostId: string, props: Property[]) {
    const reviewRows = await this.reviews.find({
      where: { recipientId: hostId, status: 'published' },
      select: ['rating'],
    });
    const reviewCount = reviewRows.length;
    const avgRating = reviewCount
      ? Math.round(
          (reviewRows.reduce((a, r) => a + r.rating, 0) / reviewCount) * 10,
        ) / 10
      : 0;

    // Completeness: average over properties of filled key fields.
    let completenessPct = 0;
    if (props.length) {
      const photoCounts = await this.photoCountsByProperty(
        props.map((p) => p.id),
      );
      const perProp = props.map((p) => {
        const checks = [
          !!p.description,
          !!p.basePrice,
          p.amenities != null,
          (photoCounts.get(p.id) ?? 0) >= 5,
          p.status === 'active',
        ];
        return checks.filter(Boolean).length / checks.length;
      });
      completenessPct = Math.round(
        (perProp.reduce((a, v) => a + v, 0) / perProp.length) * 100,
      );
    }

    const score = reviewCount
      ? Math.round(0.5 * completenessPct + 0.5 * (avgRating / 5) * 100)
      : completenessPct;
    const label =
      score >= 80
        ? 'Great job!'
        : score >= 50
          ? 'Good progress'
          : 'Keep building';

    return { score, label, completenessPct, avgRating, reviewCount };
  }

  // §4 — recommend adding photos if under target
  private async buildNextStep(propertyIds: string[]) {
    if (propertyIds.length === 0) return null;
    const currentPhotos = await this.media.count({
      where: { propertyId: In(propertyIds), mediaType: 'photo' },
    });
    if (currentPhotos >= TARGET_PHOTOS) return null;
    return {
      type: 'add_photos',
      currentPhotos,
      targetPhotos: TARGET_PHOTOS,
      message: `Hosts with ${TARGET_PHOTOS}+ photos receive 2.7x more inquiries.`,
    };
  }

  // §7 — journey from badges
  private async buildJourney(hostId: string) {
    const [allBadges, earned] = await Promise.all([
      this.badges.find({
        where: { isActive: true },
        order: { sortOrder: 'ASC' },
      }),
      this.userBadges.find({ where: { userId: hostId } }),
    ]);
    const earnedMap = new Map(earned.map((e) => [e.badgeId, e]));
    return allBadges.map((b) => {
      const e = earnedMap.get(b.id);
      return {
        name: b.name,
        description: b.description,
        iconUrl: b.iconUrl,
        achieved: !!e,
        awardedAt: e?.awardedAt?.toISOString() ?? null,
      };
    });
  }

  private async buildTomorrowPreview(hostId: string) {
    const now = new Date();
    const tomorrow = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    )
      .toISOString()
      .split('T')[0];

    const booking = await this.bookings.findOne({
      where: { hostId, status: 'confirmed', checkInDate: tomorrow },
      order: { createdAt: 'ASC' },
    });
    if (!booking) return null;

    const guest = await this.users.findOne({
      where: { id: booking.travelerId },
    });
    const guestName =
      [guest?.firstName, guest?.lastName].filter(Boolean).join(' ') ||
      'A guest';
    return { guestName, checkInDate: booking.checkInDate };
  }

  private async photoCountsByProperty(
    propertyIds: string[],
  ): Promise<Map<string, number>> {
    const rows = await this.media
      .createQueryBuilder('m')
      .select('m.property_id', 'propertyId')
      .addSelect('COUNT(*)', 'count')
      .where('m.property_id IN (:...ids)', { ids: propertyIds })
      .andWhere("m.media_type = 'photo'")
      .groupBy('m.property_id')
      .getRawMany<{ propertyId: string; count: string }>();
    return new Map(rows.map((r) => [r.propertyId, Number(r.count)]));
  }
}
