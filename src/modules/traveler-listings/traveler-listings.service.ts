import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In, SelectQueryBuilder } from 'typeorm';
import {
  allowsDayUse,
  allowsMultiDayExperience,
  maxExperienceDaysOf,
  ListingCategory,
  ListingSubType,
  Property,
} from '../properties/entities/property.entity';
import { PropertyCalendar } from '../properties/entities/property-calendar.entity';
import { Listing } from '../../listings/entities/listing.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { TravelerFavorite } from '../traveler-favorites/entities/traveler-favorite.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { CancellationPoliciesService } from '../cancellation-policies/cancellation-policies.service';
import { resolveEffectivePolicy } from '../../bookings/cancellation-policy';
import { normalizePlanSettings } from '../../bookings/payment-plan';
import { ListingSearchDto } from './dto/listing-search.dto';
import {
  FALLBACK_RADIUS_KM,
  geocodePlace,
  misspeltStateCode,
} from './search-fallback';
import { RouteListingsBodyDto } from './dto/route-listings.body.dto';
import { RoutePlannerService } from '../../routing/route-planner.service';
import {
  findStateCode,
  parsePlaceQuery,
  US_STATE_NAMES,
} from '../../parks/us-states';
import { AnalyticsService } from '../../analytics/analytics.service';
import { UserEventType } from '../../analytics/entities/user-event.entity';
import { SafetyService } from '../safety/safety.service';
import { ReviewsService } from '../../reviews/reviews.service';
import {
  earliestBookableDate,
  isCheckInInPast,
  normalizeStayRange,
} from '../../utils/stay-dates.util';
import {
  AvailabilityService,
  HOLDS_INVENTORY_SQL,
  LINKED_CALENDAR_UNITS_SQL,
  hostOpenSql,
  SchedulingModel,
  schedulingModelOf,
  experienceSlotsOf,
  recurringWeekdaysOf,
} from '../../availability/availability.service';
import {
  isConvertibleOverage,
  maxWithApproval,
} from '../../availability/over-capacity';

/**
 * One calendar for the whole traveler API.
 *
 * `unavailableDates` is the field a calendar UI greys out — the union of the
 * three reasons a date can be closed, which are also listed separately so the
 * UI can say which one applies. `availableDates` is its complement over
 * `[from, to]`, both inclusive.
 */
export interface PropertyCalendarFeed {
  propertyId: string;
  /** YYYY-MM-DD, inclusive — echoes the window actually computed. */
  from: string;
  /** YYYY-MM-DD, inclusive. */
  to: string;
  /** Raw booking rows. NOT the unavailable set on a multi-unit property. */
  bookedRanges: { checkInDate: string; checkOutDate: string }[];
  /** Bookable dates: survived the host's range, the season, blackouts and bookings. */
  availableDates: string[];
  /** The host never opened these — select_dates not picked, or out of season. */
  closedDates: string[];
  /** Host blackout dates. */
  blockedDates: string[];
  /** No unit left. */
  soldOutDates: string[];
  unavailableDates: string[];
  unitsTotal: number;
  /**
   * Units still free, keyed by date — the SAME dates as `availableDates` and no
   * others. A missing key means the date is not bookable, whatever the reason,
   * so a caller never has to re-apply the four checks itself.
   */
  unitsLeftByDate: Record<string, number>;
}

/**
 * Great-circle distance in km using the Haversine formula. Kept in this module
 * because the SQL side computes the same distance for filter/sort; running it
 * in JS on the returned rows lets us echo the number back to the client without
 * a `getRawAndEntities` round-trip.
 */
function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** A published listing near a driving route, as returned by `findAlongRoute`. */
export interface RouteListing {
  id: string;
  title: string;
  city: string | null;
  state: string | null;
  location: { lat: number; lng: number };
  listingCategory: string | null;
  listingSubType: string | null;
  basePrice: number | null;
  currency: string | null;
  coverImage: string | null;
  detour_miles: number;
  /** 0 at the start of the route, 1 at the destination. */
  route_position: number;
}

/** A cross-country trip can pass hundreds of listings; nobody scrolls past this. */
const ROUTE_LISTINGS_LIMIT = 200;

const METERS_PER_MILE = 1609.34;

/** A nearby `radiusKm` at or above this lifts the distance cap entirely. */
const UNLIMITED_RADIUS_KM = 500;

/**
 * Lowercase letters and digits only, so "New York", "new-york" and "newyork"
 * all compare equal. The output can't contain LIKE wildcards, so it needs no
 * escaping when wrapped in `%…%`.
 */
function squash(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** SQL twin of `squash()` for a column. */
function squashSql(column: string): string {
  return `regexp_replace(lower(${column}), '[^a-z0-9]', '', 'g')`;
}

/** Squashed state code or full name → 2-letter code ("newyork" / "ny" → "NY"). */
const SQUASHED_STATE_TO_CODE: Record<string, string> = Object.entries(
  US_STATE_NAMES,
).reduce(
  (acc, [code, name]) => {
    acc[squash(code)] = code;
    acc[squash(name)] = code;
    return acc;
  },
  {} as Record<string, string>,
);

/**
 * The squashed values a listing's `state` column may hold for this input.
 * Hosts type the state either way ("NY" or "New York"), so a known state
 * matches both its code and its name. Returns null when the input isn't a
 * US state.
 */
function stateMatchValues(input: string): string[] | null {
  const code = SQUASHED_STATE_TO_CODE[squash(input)];
  return code ? [squash(code), squash(US_STATE_NAMES[code])] : null;
}

/**
 * Full state name for display. Hosts type the state freely, so the column
 * holds codes ("TX"), names ("Wisconsin") and odd casing ("ILLINOIS", "Wa");
 * anything that isn't a US state passes through unchanged.
 */
function listingStateName(state: string | null): string | null {
  if (!state) return state;
  const code = findStateCode(state);
  return code ? US_STATE_NAMES[code] : state;
}

/** The listing filters `GET /traveler/listings` and `POST /traveler/listings/route` share. */
/** Kinds of place a rider sleeps in (the human side of a horse + rider stay). */
const RIDER_SUB_TYPES = new Set<string>([
  ListingSubType.entire_house,
  ListingSubType.private_cabin,
  ListingSubType.rv_trailer,
  ListingSubType.dry_camping,
]);

type ListingFilters = Pick<
  ListingSearchDto,
  | 'city'
  | 'q'
  | 'priceMin'
  | 'priceMax'
  | 'guests'
  | 'horses'
  | 'privacyType'
  | 'propertyType'
  | 'listingCategory'
  | 'listingSubType'
  | 'minBedrooms'
  | 'minBeds'
  | 'minBathrooms'
  | 'minRating'
  | 'petsAllowed'
  | 'premiumOnly'
  | 'horsesProvided'
  | 'bigRig'
  | 'hostId'
  | 'country'
  | 'checkIn'
  | 'checkOut'
  | 'amenities'
>;

/**
 * Narrows a `property` query to the listings that match the filters. One
 * definition so search and the route agree with each other (and with checkout).
 * `state`, the radius search and paging stay with the caller.
 *
 * Returns what it normalized so the caller can log the search it ran.
 */
function applyListingFilters(
  qb: SelectQueryBuilder<Property>,
  dto: ListingFilters,
): {
  normalizedCheckIn: string | undefined;
  normalizedCheckOut: string | undefined;
  amenityKeys: string[];
} {
  // Spacing, case and punctuation are ignored on both sides, so "newyork"
  // finds "New York".
  const city = squash(dto.city ?? '');
  if (city) {
    qb.andWhere(`${squashSql('property.city')} LIKE :city`, {
      city: `%${city}%`,
    });
  }

  // Free-text search box: matches the listing's title, its city, or — when
  // the text names a US state ("NY", "New York", "newyork") — its state.
  // "Craig, Colorado" / "Lorena, TX" → the state narrows, the place is the
  // text searched.
  const { place, stateCodes } = parsePlaceQuery(dto.q ?? '');
  if (stateCodes) {
    qb.andWhere(`${squashSql('property.state')} IN (:...placeStates)`, {
      placeStates: stateCodes.flatMap((c) => [
        squash(c),
        squash(US_STATE_NAMES[c]),
      ]),
    });
  }
  const q = squash(place);
  if (q) {
    const qStates = stateMatchValues(q);
    const stateClause = `${squashSql('property.state')} IN (:...qStates)`;
    const textClause = `${squashSql('property.title')} LIKE :q OR ${squashSql('property.city')} LIKE :q`;
    if (qStates && q.length === 2) {
      // A bare 2-letter code ("NY", "OR", "IN") means the state. As a
      // substring it would also hit "canyon", "pony", "inn"…, so it searches
      // the state column only.
      qb.andWhere(stateClause, { qStates });
    } else if (qStates) {
      // A full name can be a city too ("Washington"), so match either.
      qb.andWhere(`(${textClause} OR ${stateClause})`, {
        q: `%${q}%`,
        qStates,
      });
    } else {
      qb.andWhere(`(${textClause})`, { q: `%${q}%` });
    }
  }

  // A listing with no base price (the host hasn't filled one in yet) stays in
  // the results: touching the price slider must not silently drop it, since
  // its price is unknown rather than out of range.
  if (dto.priceMin !== undefined) {
    qb.andWhere(
      '(property.basePrice IS NULL OR property.basePrice >= :priceMin)',
      { priceMin: dto.priceMin },
    );
  }

  if (dto.priceMax !== undefined) {
    qb.andWhere(
      '(property.basePrice IS NULL OR property.basePrice <= :priceMax)',
      { priceMax: dto.priceMax },
    );
  }

  // With both `guests` and `horses`, an unset capacity means "doesn't apply"
  // rather than "zero": stall listings have no guest capacity and RV/guest
  // listings often have no horse count, so a strict AND matched nothing for
  // a rider searching for both. A capacity that is set must still fit, and
  // the listing must fit at least one of the two.
  const both = dto.guests !== undefined && dto.horses !== undefined;

  if (dto.guests !== undefined) {
    qb.andWhere(
      both
        ? '(property.guestCapacity IS NULL OR property.guestCapacity >= :guests)'
        : 'property.guestCapacity >= :guests',
      { guests: dto.guests },
    );
    // A party smaller than the host's minimum can't book the place, so it
    // shouldn't come back as a search result either. NULL = no minimum.
    qb.andWhere(
      '(property.minGuestCapacity IS NULL OR property.minGuestCapacity <= :guests)',
      { guests: dto.guests },
    );
  }

  if (dto.horses !== undefined) {
    qb.andWhere(
      both
        ? '(property.numberOfHorses IS NULL OR property.numberOfHorses >= :horses)'
        : 'property.numberOfHorses >= :horses',
      { horses: dto.horses },
    );
  }

  if (both) {
    qb.andWhere(
      '(property.guestCapacity IS NOT NULL OR property.numberOfHorses IS NOT NULL)',
    );
  }

  if (dto.privacyType && dto.privacyType.length > 0) {
    qb.andWhere('property.privacyType IN (:...privacyTypes)', {
      privacyTypes: dto.privacyType,
    });
  }

  if (dto.propertyType && dto.propertyType.length > 0) {
    qb.andWhere('property.propertyType IN (:...propertyTypes)', {
      propertyTypes: dto.propertyType,
    });
  }

  // "Guest + Horse" (`combined`) means a rider who needs a place for
  // themselves AND their horse. Hosts list those as separate listings (a stall
  // listing and a room/RV/camping listing), so it matches a combined listing,
  // or a guest or horse listing whose host also has the other kind published.
  //
  // `listingSubType` narrows by kind of place (RV hookup, camping, cabin…).
  // Together with `combined` it narrows the rider's side only: "stalls + an
  // RV hookup" returns hosts offering both, i.e. their stall listings and
  // their RV listings.
  const categories = dto.listingCategory ?? [];
  const subTypes = dto.listingSubType ?? [];
  const wantsBoth = categories.includes(ListingCategory.combined);
  if (wantsBoth) {
    const riderTypes = subTypes.filter((t) => RIDER_SUB_TYPES.has(t));
    const riderTypeClause = (col: string) =>
      riderTypes.length > 0 ? `AND ${col} IN (:...riderSubTypes)` : '';
    const hostHas = (category: string, extra: string) => `EXISTS (
          SELECT 1 FROM properties other
          INNER JOIN listings other_listing
            ON other_listing.property_id = other.id
           AND other_listing.status = 'published'
          WHERE other.owner_id = "property"."owner_id"
            AND other.status = 'active'
            AND other.deleted_at IS NULL
            AND other.listing_category = '${category}'
            ${extra}
        )`;
    const otherCategories = categories.filter(
      (c) => c !== ListingCategory.combined,
    );
    const clauses = [
      `("property"."listing_category" = 'combined' ${riderTypeClause('"property"."listing_sub_type"')})`,
      `("property"."listing_category" = 'guest_listing' ${riderTypeClause('"property"."listing_sub_type"')} AND ${hostHas('horse_accommodation', '')})`,
      `("property"."listing_category" = 'horse_accommodation' AND ${hostHas('guest_listing', riderTypeClause('other.listing_sub_type'))})`,
    ];
    // Other picked categories (e.g. day experiences) are added as-is: the
    // sub-type filter describes where the rider sleeps, not the experience.
    if (otherCategories.length > 0) {
      clauses.push('("property"."listing_category" IN (:...otherCategories))');
    }
    qb.andWhere(`(${clauses.join(' OR ')})`, {
      riderSubTypes: riderTypes,
      otherCategories,
    });
  } else {
    if (categories.length > 0) {
      qb.andWhere('property.listingCategory IN (:...listingCategories)', {
        listingCategories: categories,
      });
    }
    if (subTypes.length > 0) {
      qb.andWhere('property.listingSubType IN (:...listingSubTypes)', {
        listingSubTypes: subTypes,
      });
    }
  }

  if (dto.minBedrooms !== undefined) {
    qb.andWhere('property.bedrooms >= :minBedrooms', {
      minBedrooms: dto.minBedrooms,
    });
  }

  if (dto.minBeds !== undefined) {
    qb.andWhere('property.beds >= :minBeds', { minBeds: dto.minBeds });
  }

  if (dto.minBathrooms !== undefined) {
    qb.andWhere('property.bathrooms >= :minBathrooms', {
      minBathrooms: dto.minBathrooms,
    });
  }

  // Rating filter — scalar subquery on published reviews. Listings with no
  // published reviews return NULL from AVG(), which fails `>=` in Postgres
  // and gets excluded. That is the intended semantics of "min 4 stars" —
  // unrated listings can't satisfy a rating floor.
  if (dto.minRating !== undefined) {
    qb.andWhere(
      `(SELECT AVG(r.rating) FROM reviews r
          WHERE r.property_id = property.id AND r.status = 'published'
         ) >= :minRating`,
      { minRating: dto.minRating },
    );
  }

  // Pet-friendly filter: excludes listings whose host turned on the
  // "No pets in this space" rule. That rule is on every listing type, whereas
  // the `petFriendly` amenity toggle only exists on dry-camping listings, so
  // requiring it hid every horse layover, RV spot, cabin and house from a
  // traveler bringing a dog. `IS NOT TRUE` treats a NULL rules column as "no
  // pets rule set", i.e. pets are not banned.
  if (dto.premiumOnly === true) {
    qb.andWhere('property.isPremiumExperience = true');
  }

  if (dto.horsesProvided === true) {
    qb.andWhere(
      `(property.amenities ->> 'horseAvailability' IN ('host_provides', 'host_provided', 'both')
        OR property.amenities ->> 'horseProvided' = 'true')`,
    );
  }

  if (dto.bigRig === true) {
    qb.andWhere(`property.amenities ->> 'bigRigFriendly' = 'true'`);
  }

  if (dto.hostId) {
    qb.andWhere('property.ownerId = :hostId', { hostId: dto.hostId });
  }

  if (dto.country?.length) {
    qb.andWhere('UPPER(property.country) IN (:...countries)', {
      countries: dto.country.map((c) => c.toUpperCase()),
    });
  }

  if (dto.petsAllowed === true) {
    qb.andWhere(
      `jsonb_path_exists(property.rules, CAST('$.** ? (@.noPetsInSpace == true)' AS jsonpath)) IS NOT TRUE`,
    );
  }

  // Date availability: exclude properties whose calendar or existing bookings
  // conflict with the requested stay. Both dates must arrive together — a
  // half-open range has no meaningful semantics for search.
  const hasCheckIn = !!dto.checkIn;
  const hasCheckOut = !!dto.checkOut;
  if (hasCheckIn !== hasCheckOut) {
    throw new BadRequestException(
      'Provide both checkIn and checkOut, or neither',
    );
  }
  let normalizedCheckIn: string | undefined;
  let normalizedCheckOut: string | undefined;
  if (hasCheckIn && hasCheckOut) {
    const stay = normalizeStayRange(dto.checkIn!, dto.checkOut!);
    if (!stay.ok) {
      throw new BadRequestException(stay.reason);
    }
    normalizedCheckIn = stay.checkInDate;
    normalizedCheckOut = stay.checkOutDate;

    // A one-date search is a search for a day experience. Only those listings
    // can be booked that way, so surfacing anything else would hand back
    // results whose checkout then refuses the traveler's own dates.
    if (stay.isDayUse) {
      qb.andWhere(
        `(property.listing_category = 'day_experience' OR property.listing_sub_type = 'single_day_experience')`,
      );
    }

    // Drop listings the host never opened for these nights — the SQL twin of
    // `AvailabilityService.closedDates`, so search agrees with checkout on
    // select_dates and seasonal listings instead of surfacing dates that
    // `initiateBooking` will refuse.
    qb.andWhere(hostOpenSql('property'), {
      openFrom: normalizedCheckIn,
      openTo: normalizedCheckOut,
    });

    // Same half-open range convention as checkAvailability: cal.date is in
    // [checkIn, checkOut); a booking overlaps when its own range intersects.
    qb.andWhere(
      `NOT EXISTS (
          SELECT 1 FROM property_calendars cal
          WHERE cal.property_id = property.id
            AND cal.is_blocked = true
            AND cal.is_auto_blocked = false
            AND cal.date >= :availCheckIn
            AND cal.date < :availCheckOut
        )`,
      { availCheckIn: normalizedCheckIn, availCheckOut: normalizedCheckOut },
    );
    // Hide a property only when it has NO unit free on some requested night,
    // not when it merely has a booking. Summing `units_count` per night and
    // comparing against `units_total` is what stops a 10-room property
    // disappearing from search after one guest books one room.
    //
    // `HOLDS_INVENTORY_SQL` is the shared definition of "this booking holds
    // inventory" — using it here keeps search agreeing with checkout. It also
    // fixes a real bug: this filter used to count EXPIRED pending holds, so
    // an abandoned checkout hid the listing until someone cleaned it up.
    qb.andWhere(
      `NOT EXISTS (
          SELECT 1
          FROM generate_series(
            CAST(:availCheckIn AS date),
            CAST(:availCheckOut AS date) - INTERVAL '1 day',
            INTERVAL '1 day'
          ) AS night
          WHERE (
            SELECT COALESCE(SUM(b.units_count), 0)
            FROM bookings b
            WHERE b.property_id = property.id
              AND b.check_in_date <= CAST(night AS date)
              AND b.check_out_date > CAST(night AS date)
              AND ${HOLDS_INVENTORY_SQL}
          ) + ${LINKED_CALENDAR_UNITS_SQL('property.id', 'CAST(night AS date)')}
            >= GREATEST(property.units_total, 1)
        )`,
      { availCheckIn: normalizedCheckIn, availCheckOut: normalizedCheckOut },
    );
  }

  // Amenity toggles are nested under section objects inside the amenities
  // jsonb (depth and grouping vary by listing category), so a top-level
  // containment check won't find them. Match each requested amenity with a
  // recursive jsonpath (`$.**`) that finds the key set true at any depth, and
  // require all of them. Keys are sanitized to [A-Za-z0-9_] before being
  // interpolated into the jsonpath to prevent jsonpath injection.
  const amenityKeys = (dto.amenities ?? []).filter((k) =>
    /^[A-Za-z0-9_]+$/.test(k),
  );
  amenityKeys.forEach((key, i) => {
    qb.andWhere(
      `jsonb_path_exists(property.amenities, CAST(:amenityPath${i} AS jsonpath))`,
      { [`amenityPath${i}`]: `$.** ? (@.${key} == true)` },
    );
  });

  return { normalizedCheckIn, normalizedCheckOut, amenityKeys };
}

@Injectable()
export class TravelerListingsService {
  constructor(
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(PropertyCalendar)
    private readonly calendarRepo: Repository<PropertyCalendar>,
    @InjectRepository(Listing)
    private readonly listingRepo: Repository<Listing>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(TravelerFavorite)
    private readonly favoriteRepo: Repository<TravelerFavorite>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepo: Repository<BusinessProfile>,
    private readonly dataSource: DataSource,
    private readonly analytics: AnalyticsService,
    private readonly reviewsService: ReviewsService,
    private readonly safety: SafetyService,
    private readonly availabilityService: AvailabilityService,
    private readonly routePlanner: RoutePlannerService,
    private readonly cancellationPolicies: CancellationPoliciesService,
  ) {}

  /**
   * Published listings within `buffer_miles` (straight-line) of a driving
   * route, in the order a traveler reaches them, narrowed by the same filters
   * as `GET /traveler/listings` (`applyListingFilters`, plus `state`).
   *
   * Visibility is the rule `findPublished` applies — property `active`, not
   * soft-deleted, and a `published` moderation row — so drafts and listings
   * still awaiting approval never appear on a route. Keep the two in step.
   *
   * `properties` stores plain latitude/longitude columns with no spatial index,
   * so this scans every published listing. Fine at today's volume; add a GiST
   * index on the point expression once listings reach the thousands.
   */
  async findAlongRoute(
    body: RouteListingsBodyDto,
  ): Promise<{ listings: RouteListing[] }> {
    const route = await this.routePlanner.plan([
      body.from,
      ...(body.waypoints ?? []),
      body.to,
    ]);
    const bufferMeters = (body.buffer_miles ?? 25) * METERS_PER_MILE;

    const routeGeom = 'ST_SetSRID(ST_GeomFromGeoJSON(:routeJson), 4326)';
    const point =
      'ST_SetSRID(ST_MakePoint(property.longitude, property.latitude), 4326)';

    const qb = this.propertyRepo
      .createQueryBuilder('property')
      .innerJoin(
        'listings',
        'listing',
        'listing.property_id = property.id AND listing.status = :listingStatus',
        { listingStatus: 'published' },
      )
      .select('property.id', 'id')
      .addSelect('property.title', 'title')
      .addSelect('property.city', 'city')
      .addSelect('property.state', 'state')
      .addSelect('property.latitude', 'latitude')
      .addSelect('property.longitude', 'longitude')
      .addSelect('property.listingCategory', 'listing_category')
      .addSelect('property.listingSubType', 'listing_sub_type')
      .addSelect('property.basePrice', 'base_price')
      .addSelect('property.currency', 'currency')
      .addSelect(
        `(SELECT m.url FROM property_media m
           WHERE m.property_id = property.id AND m.media_type = 'photo'
           ORDER BY m.is_cover DESC, m.display_order ASC
           LIMIT 1)`,
        'cover_image',
      )
      .addSelect(
        `ST_Distance(${point}::geography, ${routeGeom}::geography)::float`,
        'detour_meters',
      )
      .addSelect(
        `ST_LineLocatePoint(${routeGeom}, ${point})::float`,
        'route_pos',
      )
      .where('property.status = :status', { status: 'active' })
      .andWhere('property.deletedAt IS NULL')
      .andWhere('property.latitude IS NOT NULL')
      .andWhere('property.longitude IS NOT NULL')
      .andWhere(
        `ST_DWithin(${point}::geography, ${routeGeom}::geography, :bufferMeters)`,
      )
      .setParameters({
        routeJson: JSON.stringify(route.geometry),
        bufferMeters,
      })
      .orderBy('route_pos', 'ASC')
      .limit(ROUTE_LISTINGS_LIMIT);

    // Listings store the state however the host typed it ("MT" or "Montana"),
    // so match either form of each requested state.
    if (body.state?.length) {
      const wanted = body.state.flatMap(
        (s) => stateMatchValues(s) ?? [squash(s)],
      );
      qb.andWhere(`${squashSql('property.state')} IN (:...routeStates)`, {
        routeStates: [...new Set(wanted)],
      });
    }
    applyListingFilters(qb, body);

    const rows = await qb.getRawMany<{
      id: string;
      title: string;
      city: string | null;
      state: string | null;
      latitude: number;
      longitude: number;
      listing_category: string | null;
      listing_sub_type: string | null;
      base_price: number | null;
      currency: string | null;
      cover_image: string | null;
      detour_meters: number;
      route_pos: number;
    }>();

    return {
      listings: rows.map((row) => ({
        id: row.id,
        title: row.title,
        city: row.city,
        state: row.state,
        stateName: listingStateName(row.state),
        location: { lat: row.latitude, lng: row.longitude },
        listingCategory: row.listing_category,
        listingSubType: row.listing_sub_type,
        basePrice: row.base_price,
        currency: row.currency,
        coverImage: row.cover_image,
        detour_miles:
          Math.round((row.detour_meters / METERS_PER_MILE) * 10) / 10,
        route_position: row.route_pos,
      })),
    };
  }

  /**
   * Published listings for the search screen. When typed text matches no
   * listing by name, it tries what the rider most likely meant before giving
   * up: a misspelt state, then everything within ~100 miles of the place
   * typed. The response says which (`searchFallback`) so the app can explain.
   */
  async findPublished(
    dto: ListingSearchDto,
    userId: string | null = null,
    /** track: false for page renders and robots (see isTravelerSearch). */
    opts: { track?: boolean } = {},
  ) {
    const first = await this.searchOnce(dto, userId);
    let result = first;
    let searchFallback: {
      kind: 'state' | 'nearby';
      place: string;
      radiusKm?: number;
    } | null = null;

    const q = dto.q?.trim() ?? '';
    const canFallBack =
      first.total === 0 &&
      q.length >= 4 &&
      dto.latitude === undefined &&
      !dto.hostId;
    if (canFallBack) {
      const stateCode = !dto.state ? misspeltStateCode(q) : null;
      if (stateCode) {
        const r = await this.searchOnce(
          { ...dto, q: undefined, state: stateCode },
          userId,
        );
        if (r.total > 0) {
          result = r;
          searchFallback = { kind: 'state', place: US_STATE_NAMES[stateCode] };
        }
      }
      if (!searchFallback) {
        const place = await geocodePlace(q);
        if (place) {
          const r = await this.searchOnce(
            {
              ...dto,
              q: undefined,
              latitude: place.latitude,
              longitude: place.longitude,
              radiusKm: FALLBACK_RADIUS_KM,
            },
            userId,
          );
          if (r.total > 0) {
            result = r;
            searchFallback = {
              kind: 'nearby',
              place: place.label,
              radiusKm: FALLBACK_RADIUS_KM,
            };
          }
        }
      }
    }

    // Track the search (first page only — paging through results isn't a new
    // search). Fire-and-forget: tracking must never slow or break browsing.
    if (first.searchEvent && opts.track !== false) {
      void this.analytics.track({
        eventType: UserEventType.search_performed,
        actorId: userId,
        subjectType: 'search',
        data: {
          ...first.searchEvent,
          resultCount: result.total,
          ...(searchFallback && {
            fallback: searchFallback.kind,
            fallbackPlace: searchFallback.place,
          }),
        },
      });
    }

    const { data, total, page, limit } = result;
    // Safety hearts, only for the riders each heart is for (see SafetyService).
    const viewer = await this.safety.identity(userId);
    const hearts = await this.safety.heartsFor(
      data.map((l) => l.id),
      viewer,
    );
    const withHearts = hearts.size
      ? data.map((l) =>
          hearts.has(l.id) ? { ...l, safetyHearts: hearts.get(l.id) } : l,
        )
      : data;
    return { data: withHearts, total, page, limit, searchFallback };
  }

  private async searchOnce(dto: ListingSearchDto, userId: string | null) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.propertyRepo
      .createQueryBuilder('property')
      .innerJoin(
        'listings',
        'listing',
        'listing.property_id = property.id AND listing.status = :listingStatus',
        { listingStatus: 'published' },
      )
      .leftJoin('property.media', 'media')
      .select([
        'property.id',
        'property.title',
        'property.description',
        'property.city',
        'property.state',
        'property.country',
        'property.latitude',
        'property.longitude',
        'property.propertyType',
        'property.listingCategory',
        'property.listingSubType',
        'property.basePrice',
        'property.pricing',
        'property.currency',
        'property.guestCapacity',
        'property.minGuestCapacity',
        'property.unitsTotal',
        'property.guestsPerUnit',
        'property.bedrooms',
        'property.beds',
        'property.bathrooms',
        'property.availabilityType',
        'property.ownerId',
        'property.publishedAt',
        'property.isPremiumExperience',
        'media.id',
        'media.url',
        'media.mediaType',
        'media.isCover',
        'media.displayOrder',
      ])
      .where('property.status = :status', { status: 'active' })
      .andWhere('property.deletedAt IS NULL')
      // Premium experiences first, then newest.
      .orderBy('property.isPremiumExperience', 'DESC')
      .addOrderBy('property.publishedAt', 'DESC')
      .skip(skip)
      .take(limit);

    // Accepts a code or a full name in any spacing/case ("NY", "New York",
    // "newyork") and matches listings stored either way. Unknown text still
    // filters (and finds nothing) rather than being silently dropped.
    if (dto.state && squash(dto.state)) {
      qb.andWhere(`${squashSql('property.state')} IN (:...states)`, {
        states: stateMatchValues(dto.state) ?? [squash(dto.state)],
      });
    }

    // Nearby / radius search. `latitude` and `longitude` come as a pair — one
    // without the other is a client bug. `radiusKm` is optional on top of the
    // pair: with it, results are filtered to a circle; without it, results are
    // simply sorted nearest-first with no distance cap.
    const hasLat = dto.latitude !== undefined;
    const hasLng = dto.longitude !== undefined;
    const hasRadius = dto.radiusKm !== undefined;
    // A radius at or above the cap means "anywhere": same as no radius.
    const capRadius = hasRadius && dto.radiusKm! < UNLIMITED_RADIUS_KM;
    if (hasLat !== hasLng) {
      throw new BadRequestException(
        'latitude and longitude must be provided together',
      );
    }
    if (hasRadius && !hasLat) {
      throw new BadRequestException('radiusKm requires latitude and longitude');
    }
    const nearbyActive = hasLat && hasLng;
    if (nearbyActive) {
      // Haversine great-circle distance in km. 6371 is Earth's mean radius.
      // Reused in ORDER BY so the SQL sort and the JS-computed distanceKm on
      // the response agree exactly.
      const haversineSql = `2 * 6371 * asin(sqrt(
        power(sin(radians(:userLat - property.latitude) / 2), 2) +
        cos(radians(:userLat)) * cos(radians(property.latitude)) *
        power(sin(radians(:userLng - property.longitude) / 2), 2)
      ))`;

      qb.andWhere('property.latitude IS NOT NULL').andWhere(
        'property.longitude IS NOT NULL',
      );

      if (capRadius) {
        // Bounding-box pre-filter: cheap `BETWEEN` comparisons that a plain
        // btree could accelerate. 1° latitude ≈ 111 km; longitude degrees
        // shrink with latitude, so scale the east-west delta by cos(lat).
        // Slight over-estimation is fine — the Haversine filter below
        // tightens the box into a proper circle.
        const latDelta = dto.radiusKm! / 111;
        const lngDelta =
          dto.radiusKm! / (111 * Math.cos((dto.latitude! * Math.PI) / 180));

        qb.andWhere('property.latitude BETWEEN :latMin AND :latMax', {
          latMin: dto.latitude! - latDelta,
          latMax: dto.latitude! + latDelta,
        })
          .andWhere('property.longitude BETWEEN :lngMin AND :lngMax', {
            lngMin: dto.longitude! - lngDelta,
            lngMax: dto.longitude! + lngDelta,
          })
          .andWhere(`${haversineSql} <= :radiusKm`, {
            userLat: dto.latitude,
            userLng: dto.longitude,
            radiusKm: dto.radiusKm,
          });
      } else {
        // Without a radius the ORDER BY still needs :userLat / :userLng bound.
        qb.setParameters({
          userLat: dto.latitude,
          userLng: dto.longitude,
        });
      }

      // Replaces the default publishedAt DESC ordering. Nearest first is what
      // a user with a "Nearby" chip expects, whether or not a radius is set.
      //
      // The distance must be ordered by its SELECT alias, not by the raw
      // expression: skip/take combined with a join sends TypeORM down its
      // "distinctAlias" pagination path, which re-applies every ORDER BY
      // criterion inside a wrapper query by splitting it on '.' and resolving
      // the first segment as a join alias. A raw expression containing
      // `property.latitude` therefore fails with "... alias was not found.
      // Maybe you forgot to join it?". A bare alias has no dot, so TypeORM
      // maps it to distinctAlias."distance_km" instead.
      qb.addSelect(haversineSql, 'distance_km').orderBy('distance_km', 'ASC');
    }

    const { normalizedCheckIn, normalizedCheckOut, amenityKeys } =
      applyListingFilters(qb, dto);

    const [properties, total] = await qb.getManyAndCount();

    // The search as analytics records it (first page only); findPublished
    // sends it once it knows the final result count.
    const searchEvent =
      page === 1
        ? {
            ...(dto.city !== undefined && { city: dto.city }),
            ...(dto.q !== undefined && { q: dto.q }),
            ...(dto.state !== undefined && { state: dto.state }),
            ...(dto.priceMin !== undefined && { priceMin: dto.priceMin }),
            ...(dto.priceMax !== undefined && { priceMax: dto.priceMax }),
            ...(normalizedCheckIn && { checkIn: normalizedCheckIn }),
            ...(normalizedCheckOut && { checkOut: normalizedCheckOut }),
            ...(dto.guests !== undefined && { guests: dto.guests }),
            ...(dto.horses !== undefined && { horses: dto.horses }),
            ...(dto.privacyType &&
              dto.privacyType.length > 0 && { privacyType: dto.privacyType }),
            ...(dto.propertyType &&
              dto.propertyType.length > 0 && {
                propertyType: dto.propertyType,
              }),
            ...(dto.listingCategory &&
              dto.listingCategory.length > 0 && {
                listingCategory: dto.listingCategory,
              }),
            ...(dto.listingSubType &&
              dto.listingSubType.length > 0 && {
                listingSubType: dto.listingSubType,
              }),
            ...(dto.minBedrooms !== undefined && {
              minBedrooms: dto.minBedrooms,
            }),
            ...(dto.minBeds !== undefined && { minBeds: dto.minBeds }),
            ...(dto.minBathrooms !== undefined && {
              minBathrooms: dto.minBathrooms,
            }),
            ...(dto.minRating !== undefined && { minRating: dto.minRating }),
            ...(dto.petsAllowed === true && { petsAllowed: true }),
            ...(dto.premiumOnly === true && { premiumOnly: true }),
            ...(dto.horsesProvided === true && { horsesProvided: true }),
            ...(dto.bigRig === true && { bigRig: true }),
            ...(dto.hostId && { hostId: dto.hostId }),
            ...(dto.country?.length && { country: dto.country }),
            ...(nearbyActive && {
              latitude: dto.latitude,
              longitude: dto.longitude,
              ...(dto.radiusKm !== undefined && { radiusKm: dto.radiusKm }),
            }),
            ...(amenityKeys.length > 0 && { amenities: amenityKeys }),
          }
        : null;

    // Resolve which properties are favorited by this user in one query
    let favoritedIds = new Set<string>();
    if (userId && properties.length > 0) {
      const ids = properties.map((p) => p.id);
      const favs = await this.favoriteRepo.find({
        where: { userId, propertyId: In(ids) },
        select: ['propertyId'],
      });
      favoritedIds = new Set(favs.map((f) => f.propertyId));
    }

    // Aggregate rating (avg + count) per property in one grouped query
    const ratings = await this.reviewsService.ratingsForProperties(
      properties.map((p) => p.id),
    );

    const data = properties.map((p) => {
      const sortedMedia =
        p.media && p.media.length > 0
          ? [...p.media].sort(
              (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0),
            )
          : [];
      const coverImage =
        sortedMedia.find((m) => m.isCover)?.url ?? sortedMedia[0]?.url ?? null;

      return {
        media: sortedMedia.map((m) => ({
          id: m.id,
          url: m.url,
          mediaType: m.mediaType,
          isCover: m.isCover,
          displayOrder: m.displayOrder,
        })),
        id: p.id,
        title: p.title,
        description: p.description,
        city: p.city,
        state: p.state,
        stateName: listingStateName(p.state),
        country: p.country,
        latitude: p.latitude,
        longitude: p.longitude,
        propertyType: p.propertyType,
        listingCategory: p.listingCategory,
        listingSubType: p.listingSubType,
        isPremiumExperience: p.isPremiumExperience ?? false,
        basePrice: p.basePrice,
        pricing: p.pricing,
        currency: p.currency,
        guestCapacity: p.guestCapacity,
        minGuestCapacity: p.minGuestCapacity ?? null,
        unitsTotal: p.unitsTotal ?? 1,
        bedrooms: p.bedrooms,
        beds: p.beds,
        bathrooms: p.bathrooms,
        availabilityType: p.availabilityType,
        hostId: p.ownerId,
        publishedAt: p.publishedAt?.toISOString() ?? null,
        coverImage,
        isFavorited: favoritedIds.has(p.id),
        rating: ratings.get(p.id) ?? { average: 0, count: 0 },
        distanceKm:
          nearbyActive && p.latitude !== null && p.longitude !== null
            ? Math.round(
                haversineKm(
                  dto.latitude!,
                  dto.longitude!,
                  p.latitude,
                  p.longitude,
                ) * 10,
              ) / 10
            : null,
      };
    });

    return { data, total, page, limit, searchEvent };
  }

  async findOnePublished(propertyId: string, userId: string | null = null) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId, status: 'active' },
      relations: { media: true, horseProfile: true },
      order: { media: { displayOrder: 'ASC' } },
    });

    if (!property) {
      throw new NotFoundException('Property not found or not available');
    }

    // Verify it has a published listing
    const listing = await this.listingRepo.findOne({
      where: { propertyId, status: 'published' },
    });
    if (!listing) {
      throw new NotFoundException('Property not found or not available');
    }

    // Track the listing view (fire-and-forget). ownerId is denormalized so
    // the host dashboard can count views with a single indexed query.
    void this.analytics.track({
      eventType: UserEventType.listing_view,
      actorId: userId,
      subjectType: 'property',
      subjectId: property.id,
      ownerId: property.ownerId,
    });

    const isFavorited = userId
      ? !!(await this.favoriteRepo.findOne({ where: { userId, propertyId } }))
      : false;

    // Rating summary (avg + star breakdown) and a preview of the latest
    // reviews so the detail page doesn't need an extra round-trip. The full
    // paginated list stays at GET /properties/:propertyId/reviews.
    //
    // The calendar comes from the same helper that serves `/booked-dates`, over
    // the same today → +1 year window, so the two calendars in the API cannot
    // disagree. It runs alongside the review queries rather than after them, so
    // the wider window costs no extra wall-clock time.
    //
    // The business lookup is ungated: it returns the owner's business profile
    // id whenever the row exists. GET /traveler/businesses/:id/listings still
    // applies its own visibility gate (insurance approved + owner ID-verified),
    // so a non-null businessId here CAN 404 there — the app must handle that.
    const [
      ratingSummary,
      recentReviewsPage,
      calendar,
      business,
      policySources,
    ] = await Promise.all([
      this.reviewsService.summaryForProperty(propertyId),
      this.reviewsService.listForProperty(propertyId, 1, 3),
      this.calendarFeed(property, undefined, undefined, userId),
      this.businessProfileRepo.findOne({
        where: { userId: property.ownerId },
        select: ['id'],
      }),
      // The terms a traveler is agreeing to when they book. Enforcing terms
      // that were never shown would not be defensible, so this is part of the
      // detail payload rather than a separate call.
      //
      // Resolved through the same chain `cancelBooking` uses, rather than read
      // off one column: a listing's terms can come from its own approved
      // ladder, its typed preset override, the legacy `rules` value, or the
      // host's account default — and showing the wrong rung here means the
      // refund a traveler is later given will not match what they were quoted.
      this.cancellationPolicies.loadSources(property),
    ]);

    // No snapshot: nothing has been booked yet, so this is the terms as they
    // stand right now. A booking freezes its own copy at payment time.
    const effectivePolicy = resolveEffectivePolicy(null, policySources);
    const safetyHearts =
      (
        await this.safety.heartsFor(
          [property.id],
          await this.safety.identity(userId),
        )
      ).get(property.id) ?? null;

    return {
      safetyHearts,
      id: property.id,
      title: property.title,
      description: property.description,
      address: property.address,
      city: property.city,
      state: property.state,
      stateName: listingStateName(property.state),
      zipcode: property.zipcode,
      country: property.country,
      latitude: property.latitude,
      longitude: property.longitude,
      propertyType: property.propertyType,
      privacyType: property.privacyType,
      listingCategory: property.listingCategory,
      listingSubType: property.listingSubType,
      privacyMode: property.privacyMode,
      parkingType: property.parkingType,
      availabilityType: property.availabilityType,
      guestCapacity: property.guestCapacity,
      minGuestCapacity: property.minGuestCapacity ?? null,
      unitsTotal: property.unitsTotal ?? 1,
      guestsPerUnit: property.guestsPerUnit ?? null,
      bedrooms: property.bedrooms,
      beds: property.beds,
      bathrooms: property.bathrooms,
      highlight: property.highlight,
      basePrice: property.basePrice,
      currency: property.currency,
      amenities: property.amenities,
      pricing: property.pricing,
      rules: property.rules,
      /**
       * The listing's cancellation terms. `mode: 'preset'` means the legacy
       * `rules.cancellationPolicy` window applies. `mode: 'custom'` carries
       * the host's approved ladder — a refund under it is reviewed by RideJoy
       * before it is issued, so present it as a schedule, not a guarantee.
       */
      cancellationPolicy:
        effectivePolicy.mode === 'custom'
          ? {
              mode: 'custom' as const,
              tiers: effectivePolicy.tiers,
              notes: effectivePolicy.notes,
              nonRefundableDepositCents:
                effectivePolicy.nonRefundableDepositCents,
              reviewedOnCancellation: true,
            }
          : {
              mode: 'preset' as const,
              preset: effectivePolicy.preset,
              nonRefundableDepositCents:
                effectivePolicy.nonRefundableDepositCents,
              reviewedOnCancellation: false,
            },
      /**
       * Deposit now, the rest monthly — null when the listing doesn't offer it.
       * Whether it applies to particular dates comes from
       * GET /traveler/bookings/payment-plan-preview.
       */
      paymentPlan: normalizePlanSettings(property.paymentPlan),
      numberOfHorses: property.numberOfHorses,
      numberOfStalls: property.numberOfStalls,
      numberOfPaddocks: property.numberOfPaddocks,
      horseSpace: property.horseSpace ?? null,
      hostId: property.ownerId,
      businessId: business?.id ?? null,
      publishedAt: property.publishedAt?.toISOString() ?? null,
      media: (property.media ?? []).map((m) => ({
        id: m.id,
        url: m.url,
        mediaType: m.mediaType,
        category: m.category,
        caption: m.caption,
        altText: m.altText,
        displayOrder: m.displayOrder,
        isCover: m.isCover,
      })),
      isFavorited,
      rating: ratingSummary,
      recentReviews: recentReviewsPage.data,
      totalReviews: recentReviewsPage.total,
      horseProfile: property.horseProfile ?? null,
      calendar: {
        ...calendar,
        seasonStart: property.seasonStart,
        seasonEnd: property.seasonEnd,
        seasonRecurring: property.seasonRecurring ?? true,
      },
    };
  }

  /**
   * Calendar feed for the property page.
   *
   * `unavailableDates` is the one field a calendar UI should grey out. It is the
   * union of everything that can close a date:
   *   - `closedDates`  — the host never opened it (select_dates / out of season)
   *   - `blockedDates` — the host blacked it out by hand
   *   - `soldOutDates` — every unit is taken
   *
   * The three parts are also returned separately so the UI can explain *why* a
   * date is closed, which reads very differently to a traveler ("the host isn't
   * taking bookings then" vs "fully booked").
   *
   * `bookedRanges` is raw booking data — on a multi-unit property a date can
   * appear there and still be bookable, so never grey out on that field alone.
   * It is kept for existing clients and for hosts looking at their occupancy.
   *
   * Both `from` and `to` are INCLUSIVE.
   */
  async getBookedDates(
    propertyId: string,
    from?: string,
    to?: string,
    viewerId: string | null = null,
  ): Promise<PropertyCalendarFeed> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    return this.calendarFeed(property, from, to, viewerId);
  }

  /**
   * The calendar feed itself, off an already-loaded property.
   *
   * Both the property detail page and `/booked-dates` serve this, so the two
   * calendars in the API cannot drift apart again. The detail endpoint used to
   * compute its own from 90 days of raw `property_calendars` rows, which meant
   * it disagreed with `/booked-dates` on both window length and meaning — an
   * `always_available` listing has no rows at all, so its `availableDates` came
   * back empty while `/booked-dates` correctly reported the whole year open.
   */
  private async calendarFeed(
    property: Property,
    from?: string,
    to?: string,
    /** Signed-in traveler: their own unpaid checkout holds don't block them. */
    viewerId: string | null = null,
  ): Promise<PropertyCalendarFeed> {
    const propertyId = property.id;
    // Default window opens on the earliest date still "today" anywhere, so a
    // traveler west of UTC still sees their own today after UTC midnight.
    const fromDate = from ?? earliestBookableDate();
    const toDate =
      to ??
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
    // Exclusive end for the half-open range helpers; `toDate` itself is included.
    const rangeEnd = new Date(new Date(toDate).getTime() + 86_400_000)
      .toISOString()
      .split('T')[0];

    const [bookings, calendarRows] = await Promise.all([
      // Active bookings whose range overlaps [fromDate, toDate]
      this.bookingRepo
        .createQueryBuilder('b')
        .select(['b.checkInDate', 'b.checkOutDate'])
        .where('b.propertyId = :propertyId', { propertyId })
        // An unpaid hold only counts while it is live, and never against the
        // traveler who made it (their payment may have failed; they retry).
        .andWhere(
          `(b.status IN ('awaiting_host', 'confirmed')
            OR (b.status = 'pending' AND b.holdExpiresAt > now()
                AND NOT (b.travelerId = :viewer AND b.bookingGroupId IS NULL)))`,
          { viewer: viewerId ?? '00000000-0000-0000-0000-000000000000' },
        )
        .andWhere('b.checkOutDate > :from', { from: fromDate })
        .andWhere('b.checkInDate < :to', { to: rangeEnd })
        .getMany(),

      // Host-blocked calendar dates in range
      this.calendarRepo
        .createQueryBuilder('cal')
        .select('cal.date')
        .where('cal.propertyId = :propertyId', { propertyId })
        // Host blackout dates only; sold-out dates come back as soldOutDates.
        .andWhere('cal.isBlocked = true')
        .andWhere('cal.isAutoBlocked = false')
        .andWhere('cal.date >= :from', { from: fromDate })
        .andWhere('cal.date <= :to', { to: toDate })
        .orderBy('cal.date', 'ASC')
        .getMany(),
    ]);

    const toIso = (d: Date | string) => new Date(d).toISOString().split('T')[0];

    // Which of those dates are actually SOLD OUT. A 10-room property with one
    // booking has nine units left, so the date is still open for business.
    //
    // `getDailyUsage` and `closedDates` both take a half-open range, so `to`
    // has to be pushed out a day for the caller's inclusive `to` to be covered.
    // Without this the last day of the requested window came back with no
    // `unitsLeftByDate` entry while still appearing in `blockedDates`.
    const unitsTotal = Math.max(1, property.unitsTotal ?? 1);
    const [usage, closedDates] = await Promise.all([
      this.availabilityService.getDailyUsage(propertyId, fromDate, rangeEnd, {
        excludeHoldsOfTravelerId: viewerId,
      }),
      this.availabilityService.closedDates(property, fromDate, rangeEnd),
    ]);

    const leftByDate = new Map<string, number>();
    const soldOutDates: string[] = [];
    for (const day of usage) {
      const left = Math.max(0, unitsTotal - day.units);
      leftByDate.set(day.date, left);
      if (left === 0) soldOutDates.push(day.date);
    }

    const blockedDates = calendarRows.map((c) => toIso(c.date));

    // `usage` has one row per night in the window, so it doubles as the list of
    // every date asked for — the complement of `unavailable` is what is open.
    const unavailable = new Set([
      ...closedDates,
      ...blockedDates,
      ...soldOutDates,
    ]);
    const availableDates = usage
      .map((d) => d.date)
      .filter((d) => !unavailable.has(d));

    // Keyed on `availableDates` and nothing else, so a date that survived all
    // four checks — the host's own range, the season, blackouts and bookings —
    // is exactly a date present here. A caller can treat a missing key as "not
    // bookable" without re-deriving any of that. Counting units for a date the
    // host never opened would only invite someone to book it.
    const unitsLeftByDate: Record<string, number> = {};
    for (const date of availableDates) {
      unitsLeftByDate[date] = leftByDate.get(date) ?? 0;
    }

    return {
      propertyId,
      from: fromDate,
      to: toDate,
      bookedRanges: bookings.map((b) => ({
        checkInDate: b.checkInDate!,
        checkOutDate: b.checkOutDate!,
      })),
      availableDates,
      blockedDates,
      closedDates,
      soldOutDates,
      unavailableDates: [...unavailable].sort(),
      unitsTotal,
      unitsLeftByDate,
    };
  }

  /**
   * Is `units` worth of inventory free across ALL nights in [checkIn, checkOut)?
   *
   * Must agree with `initiateBooking` — both run the same capacity gates via
   * AvailabilityService, or the UI would offer dates that checkout rejects.
   * `unitsLeft` is the smallest number of units free on any requested night, so
   * the UI can show "3 rooms left" instead of a bare yes/no.
   */
  async checkAvailability(
    propertyId: string,
    checkIn: string,
    checkOut: string,
    units = 1,
    /**
     * Optional. Supply it and the answer also says whether the stay would
     * need host approval. Omit it and the response is exactly what it was
     * before this existed.
     */
    party: { guests?: number; horses?: number } = {},
    /** Signed-in traveler: their own unpaid checkout holds don't block them. */
    viewerId: string | null = null,
  ): Promise<{
    available: boolean;
    /** True when bookable ONLY as a host-approval request. */
    requiresApproval?: boolean;
    approvalReason?: 'over_capacity' | 'request_to_book';
    overage?: { gate: string; limit: number; requested: number }[];
    overageMessage?: string;
    /** The largest party we will even ask the host about. */
    maxGuestsWithApproval?: number | null;
    blockedDates: string[];
    closedDates?: string[];
    unitsLeft?: number;
    unitsTotal?: number;
    minGuestCapacity?: number | null;
    guestCapacity?: number | null;
    /** True when checkIn === checkOut and this listing sells single days. */
    isDayUse?: boolean;
    reason?: string;
  }> {
    if (isCheckInInPast(checkIn)) {
      return {
        available: false,
        blockedDates: [],
        reason: 'Check-in date must be in the future',
      };
    }

    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: [
        'id',
        'unitsTotal',
        'guestsPerUnit',
        'guestCapacity',
        'minGuestCapacity',
        'numberOfHorses',
        'availabilityType',
        'seasonStart',
        'seasonEnd',
        'seasonRecurring',
        // The scheduling model and its weekdays decide which dates are open.
        'amenities',
        'details',
        // Only these two decide whether a single date is a bookable stay.
        'listingCategory',
        'listingSubType',
      ],
    });
    if (!property) {
      return {
        available: false,
        blockedDates: [],
        reason: 'Property not found',
      };
    }

    // Same rule as initiateBooking, and it has to run after the property loads
    // for the same reason: only a day-experience listing sells a single date.
    // A same-day request normalizes to a one-night range so the gates below —
    // all of which read a half-open range — actually see it. If this probe and
    // checkout disagreed, the UI would offer dates checkout then refuses.
    const stay = normalizeStayRange(checkIn, checkOut, {
      allowDayUse: allowsDayUse(property),
      allowMultiDay: allowsMultiDayExperience(property),
      maxDays: maxExperienceDaysOf(property),
    });
    if (!stay.ok) {
      return { available: false, blockedDates: [], reason: stay.reason };
    }
    const rangeEnd = stay.checkOutDate;
    const isDayUse = stay.isDayUse;

    // Gate 1 — did the host open these dates at all? A select_dates listing is
    // closed on every date the host did not pick, and a seasonal one outside
    // its season, regardless of how empty the calendar is.
    const closed = await this.availabilityService.closedDates(
      property,
      checkIn,
      rangeEnd,
    );
    if (closed.length > 0) {
      return {
        available: false,
        blockedDates: [],
        closedDates: closed,
        reason: 'The host is not accepting bookings on some of these dates',
      };
    }

    // Gate 2 — host blackout dates.
    const blocked = await this.calendarRepo
      .createQueryBuilder('cal')
      .where('cal.propertyId = :propertyId', { propertyId })
      .andWhere('cal.date >= :checkIn', { checkIn })
      .andWhere('cal.date < :checkOut', { checkOut: rangeEnd })
      // Host blocks only — a sold-out date is handled by the capacity check
      // below, which knows how many units are left.
      .andWhere('cal.isBlocked = true')
      .andWhere('cal.isAutoBlocked = false')
      .getMany();

    if (blocked.length > 0) {
      const toIso = (d: Date) => new Date(d).toISOString().split('T')[0];
      return {
        available: false,
        blockedDates: blocked.map((b) => toIso(b.date)),
        reason: 'Some dates are not available',
      };
    }

    // Gate 3 — capacity, not a boolean: a property with units left is still
    // available even though it already has bookings on these dates.

    const unitsTotal = Math.max(1, property.unitsTotal ?? 1);
    const usage = await this.availabilityService.getDailyUsage(
      propertyId,
      checkIn,
      rangeEnd,
      { excludeHoldsOfTravelerId: viewerId },
    );
    const unitsLeft = usage.reduce(
      (min, day) => Math.min(min, unitsTotal - day.units),
      unitsTotal,
    );

    if (unitsLeft < units) {
      return {
        available: false,
        blockedDates: usage
          .filter((d) => unitsTotal - d.units < units)
          .map((d) => d.date),
        unitsLeft: Math.max(0, unitsLeft),
        unitsTotal,
        minGuestCapacity: property.minGuestCapacity ?? null,
        guestCapacity: property.guestCapacity ?? null,
        reason:
          unitsLeft <= 0
            ? 'These dates are already booked'
            : `Only ${unitsLeft} of ${unitsTotal} units left on these dates`,
      };
    }

    // Echoed back so the booking screen can gate the guest stepper before
    // checkout instead of finding out at initiateBooking. null = no minimum.
    const capacity = AvailabilityService.capacityOf(property);
    // "Request to Book": every booking goes to the host, so say so up front.
    const requestOnly =
      schedulingModelOf(property) === SchedulingModel.requestToBook;
    const base = {
      available: true as const,
      blockedDates: [] as string[],
      ...(requestOnly
        ? { requiresApproval: true, approvalReason: 'request_to_book' as const }
        : {}),
      isDayUse,
      unitsLeft: Math.max(0, unitsLeft),
      unitsTotal,
      minGuestCapacity: property.minGuestCapacity ?? null,
      guestCapacity: property.guestCapacity ?? null,
      maxGuestsWithApproval: capacity.guestCapacity
        ? maxWithApproval(capacity.guestCapacity)
        : null,
    };

    /*
     * No party supplied → the old response, byte for byte. Guest capacity was
     * never checked here, so an app that does not send `guests` keeps exactly
     * today's behaviour and cannot be surprised by a new `available: false`.
     * The approval disclosure only appears once a client opts in by asking.
     */
    if (party.guests === undefined) return base;

    const capReq = {
      propertyId,
      checkInDate: checkIn,
      checkOutDate: rangeEnd,
      units,
      guests: party.guests,
      horses: party.horses ?? 0,
    };
    const verdict = await this.availabilityService.checkCapacity(
      capacity,
      capReq,
    );
    if (verdict.ok) return { ...base, requiresApproval: requestOnly };

    const breaches = AvailabilityService.staticBreaches(capacity, capReq);
    const convertible = breaches.filter((b) => b.convertible);

    // Availability, or a limit the host cannot waive → genuinely unbookable.
    if (
      verdict.breach !== 'static' ||
      convertible.length === 0 ||
      breaches.some((b) => !b.convertible)
    ) {
      return { ...base, available: false, reason: verdict.reason };
    }

    const beyond = convertible.find((b) => !isConvertibleOverage(b));
    if (beyond) {
      return {
        ...base,
        available: false,
        reason: `This listing takes up to ${beyond.limit}. The most we can ask the host for is ${maxWithApproval(
          beyond.limit,
        )}.`,
      };
    }

    // The same residual test checkout runs: is the overage the only problem?
    const residual = await this.availabilityService.checkCapacity(
      capacity,
      AvailabilityService.clampToCapacity(capacity, capReq),
    );
    if (!residual.ok) {
      return { ...base, available: false, reason: residual.reason };
    }

    /*
     * Bookable, but only as a request. Deliberately NOT `available: false` —
     * that would grey out the Book button for exactly the parties this feature
     * exists to serve. The app shows the approval-and-charge disclosure from
     * `overageMessage` before the payment step.
     */
    return {
      ...base,
      requiresApproval: true,
      approvalReason: 'over_capacity' as const,
      overage: convertible.map(({ gate, limit, requested }) => ({
        gate,
        limit,
        requested,
      })),
      overageMessage: `${convertible[0].reason} The host will need to approve this booking, and you are charged at checkout.`,
    };
  }

  /**
   * The day-experience recurring time slots for `date`'s weekday, each with
   * how many guests are already booked into it — what the traveler app shows
   * as a slot picker before checkout. A listing with no slots configured (the
   * overwhelming majority) returns an empty array; existing callers of
   * `checkAvailability` are unaffected by this method's existence.
   */
  async getExperienceSlots(
    propertyId: string,
    date: string,
  ): Promise<
    {
      startTime: string;
      endTime: string;
      maxGuests: number;
      guestsBooked: number;
      guestsRemaining: number;
      isFull: boolean;
    }[]
  > {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: ['id', 'details'],
    });
    if (!property) throw new NotFoundException('Property not found');

    const slots = experienceSlotsOf(property);
    if (slots.length === 0) return [];

    // A half-set recurring schedule (no weekdays chosen yet) is treated as
    // open every day, matching `recurringOpenSql`/`recurringWeekdaysOf`.
    const weekdays = recurringWeekdaysOf(property);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekdays.length > 0 && !weekdays.includes(weekday)) return [];

    return Promise.all(
      slots.map(async (slot) => {
        const guestsBooked = await this.availabilityService.getSlotUsage(
          propertyId,
          date,
          slot.startTime,
        );
        return {
          startTime: slot.startTime,
          endTime: slot.endTime,
          maxGuests: slot.maxGuests,
          guestsBooked,
          guestsRemaining: Math.max(0, slot.maxGuests - guestsBooked),
          isFull: guestsBooked >= slot.maxGuests,
        };
      }),
    );
  }
}
