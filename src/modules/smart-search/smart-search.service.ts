import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from '../properties/entities/property.entity';
import { Fairground } from '../../fairgrounds/entities/fairground.entity';
import { User } from '../../users/entities/user.entity';
import { RoutePlannerService } from '../../routing/route-planner.service';
import { AnalyticsService } from '../../analytics/analytics.service';
import { UserEventType } from '../../analytics/entities/user-event.entity';
import {
  geocodePlace,
  milesBetween,
  type PlaceBias,
  reverseGeocode,
  type GeocodedPlace,
} from '../traveler-listings/search-fallback';
import { US_STATE_NAMES } from '../../parks/us-states';
import { parseTrip, type TripIntent } from './trip-parser';
import { findInterstate, statesMentioned, stretchInState } from './interstates';
import { aiParseTrip, mergeIntents } from './ai-trip-parser';
import { mergeBrief, ruleBrief, type TripBrief } from './trip-brief';
import { readTraits } from './listing-traits';
import { DEFAULT_HOURS_PER_DAY, nightStops, priceUnit } from './route-nights';
import type {
  RecommendTripBodyDto,
  TripPlanBodyDto,
} from './dto/smart-search.dto';
import {
  buildTrips,
  categoriesFor,
  funFromNotes,
  isOpenEnded,
  maxMilesFor,
  type Candidate,
  type TripIdea,
} from './trip-recommender';

const METERS_PER_MILE = 1609.344;
/** Overnight stops: horse layovers plus the people side (cabins, RV sites). */
const OVERNIGHT_CATEGORIES = ['horse_accommodation', 'guest_listing'];
const NIGHT_RADIUS_MILES = [50, 100];
const STOP_LIMIT = 6;
/** How far off the road an "along the way" stay can be. */
const ALONG_MILES = 30;

export interface StopCard {
  id: string;
  title: string;
  city: string | null;
  state: string | null;
  coverImage: string | null;
  basePrice: number | null;
  priceUnit: string;
  listingCategory: string | null;
  milesAway: number;
  bigRigFriendly: boolean;
  latitude: number | null;
  longitude: number | null;
}

export interface TripNight {
  night: number;
  date: string | null;
  label: string | null;
  latitude: number;
  longitude: number;
  milesFromStart: number;
  /** How far we looked: 50, or 100 when nothing was within 50. */
  searchedMiles: number;
  stops: StopCard[];
  fairgroundsNearby: number;
}

export interface TripPlan {
  from: GeocodedPlace;
  to: GeocodedPlace;
  miles: number;
  driveHours: number;
  hoursPerDay: number;
  /** The drive as [latitude, longitude] points, thinned to at most ~400 for a map line. */
  path: Array<[number, number]>;
  /** Overnight stays within 30 miles of the road, in the order you reach them. */
  along: StopCard[];
  nights: TripNight[];
  arrival: { date: string | null; stops: StopCard[]; searchedMiles: number };
}

export interface SmartSearchResult {
  text: string;
  intent: TripIntent;
  /** "ai" when Claude helped read it, "rules" when the built-in reader did it alone. */
  readBy: 'ai' | 'rules';
  places: {
    from: GeocodedPlace | null;
    to: GeocodedPlace | null;
    near: GeocodedPlace | null;
  };
  /**
   * True for "recommend a trip for me" and the like: no place to search yet,
   * so the app should ask the trip questions instead of listing what's nearby.
   */
  openEnded: boolean;
  /** "I-70" when the trip is a stretch of interstate ("I'm on I-70 through MO"). */
  highway: string | null;
  /** States the rider named or meant ("Wyoming or Montana", "out west"); [] when none. */
  states: string[];
  /** Who's coming, what sounds fun, riding level and the rest, for the trip chat. */
  brief: TripBrief;
}

export interface TripRecommendations {
  /** Where we measured "close" from, when we knew. */
  from: PlaceBias | null;
  trips: TripIdea[];
}

const STATE_CODE_BY_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATE_NAMES).map(([code, name]) => [
    name.toLowerCase(),
    code,
  ]),
);

/** "Sioux Falls, South Dakota" → "Sioux Falls, SD"; a bare state stays spelled out. */
export function shortLabel(label: string): string {
  const parts = label.split(',').map((x) => x.trim());
  if (parts.length < 2) return label;
  const code = STATE_CODE_BY_NAME[parts[parts.length - 1].toLowerCase()];
  return code ? [...parts.slice(0, -1), code].join(', ') : label;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Leaves out stays whose host turned on "No pets in this space". */
const NO_PETS_RULE_SQL = `jsonb_path_exists(property.rules, CAST('$.** ? (@.noPetsInSpace == true)' AS jsonpath)) IS NOT TRUE`;

@Injectable()
export class SmartSearchService {
  private readonly logger = new Logger(SmartSearchService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly routePlanner: RoutePlannerService,
    private readonly analytics: AnalyticsService,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Fairground)
    private readonly fairgroundRepo: Repository<Fairground>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async interpret(
    text: string,
    userId: string | null = null,
    todayIso?: string,
    here: PlaceBias | null = null,
  ): Promise<SmartSearchResult> {
    const parsedToday = todayIso ? new Date(`${todayIso}T12:00:00Z`) : null;
    const today =
      parsedToday && !Number.isNaN(parsedToday.getTime())
        ? parsedToday
        : new Date();
    const rules = parseTrip(text, today);
    const key = this.config.get<string>('ANTHROPIC_API_KEY');
    const ai = key
      ? await aiParseTrip(
          text,
          today,
          key,
          this.config.get<string>('SMART_SEARCH_MODEL') ?? 'claude-haiku-5-5',
        )
      : null;
    const intent = mergeIntents(rules, ai?.intent ?? null);
    const brief = mergeBrief(ruleBrief(text), ai?.brief ?? null);
    if (!intent.people && (brief.adults || brief.kids))
      intent.people = (brief.adults ?? 1) + (brief.kids ?? 0);
    const isState = (p: string | null) =>
      !!p &&
      STATE_CODE_BY_NAME[p.replace(/,.*$/, '').trim().toLowerCase()] !==
        undefined;
    // "somewhere in New England": a region, not a place to geocode.
    if (
      intent.near &&
      statesMentioned(intent.near, US_STATE_NAMES).length >= 2
    ) {
      intent.near = null;
      if (intent.kind === 'place') intent.kind = 'browse';
    }
    // Planning a trip somewhere in a state ("a western trip to Texas"): the
    // state is where to look, not a point to drive to or search around.
    if (brief.wantsIdeas && brief.states.length > 0) {
      if (intent.kind === 'route' && isState(intent.to)) {
        intent.from = null;
        intent.to = null;
        intent.kind = 'browse';
      }
      if (intent.kind === 'place' && isState(intent.near)) {
        intent.near = null;
        intent.kind = 'browse';
      }
    }

    const bias = here ?? (await this.homeOf(userId));
    let nearOverride: GeocodedPlace | null = null;
    const [from, to, near0] = await Promise.all([
      intent.from ? geocodePlace(intent.from, bias) : null,
      intent.to ? geocodePlace(intent.to, bias) : null,
      intent.near ? geocodePlace(intent.near, bias) : null,
    ]);
    let near = near0;
    // "I'm on I-70 through MO": the stretch of that road across that state.
    // With a destination ("…a stop in South Carolina", "…a place in
    // Florence, SC"), plan toward it, not around where they are now.
    let highway: string | null = null;
    let hwFrom: GeocodedPlace | null = null;
    let hwTo: GeocodedPlace | null = null;
    const road = findInterstate(text);
    const townRoute = !!(from && to && isTown(from) && isTown(to));
    if (road && !townRoute) {
      const nowIn = stateIn(text);
      const dest =
        to ??
        (near && (isTown(near) || stateOfPlace(near) !== nowIn) ? near : null);
      const destState = dest ? stateOfPlace(dest) : destStateIn(text);
      if (dest && isTown(dest)) {
        // A town to aim for: stays near that town.
        intent.kind = 'place';
        intent.near = dest.label;
        intent.from = null;
        intent.to = null;
        if (!intent.category) intent.category = 'overnight';
        nearOverride = dest;
      } else {
        const state =
          destState && destState !== nowIn ? destState : (nowIn ?? destState);
        const stretch = state ? stretchInState(road, state) : null;
        if (stretch) {
          [hwFrom, hwTo] = await Promise.all([
            geocodePlace(stretch.from),
            geocodePlace(stretch.to),
          ]);
          if (hwFrom && hwTo) highway = road;
          // Drive the stretch from the end nearest the rider.
          if (
            hwFrom &&
            hwTo &&
            bias &&
            milesBetween(bias, hwTo) < milesBetween(bias, hwFrom)
          )
            [hwFrom, hwTo] = [hwTo, hwFrom];
        }
      }
    }
    if (nearOverride) near = nearOverride;
    for (const p of [from, to, near, hwFrom, hwTo])
      if (p) p.label = shortLabel(p.label);
    if (from) intent.from = from.label || intent.from;
    if (to) intent.to = to.label || intent.to;
    if (near) intent.near = near.label || intent.near;
    if (nearOverride) {
      intent.from = null;
      intent.to = null;
    } else if (intent.kind === 'route' && !(from && to))
      intent.kind = near ? 'place' : 'browse';
    if (intent.kind === 'place' && !near) intent.kind = 'browse';
    if (highway && hwFrom && hwTo) {
      intent.kind = 'route';
      intent.from = hwFrom.label;
      intent.to = hwTo.label;
      intent.near = null;
      if (!intent.category) intent.category = 'overnight';
    }
    // "Wyoming or Colorado, Utah, Montana" / "out west": a region, not a
    // place — ask the trip questions and pick trips in those states.
    const states =
      highway || intent.kind === 'route'
        ? []
        : brief.states.length
          ? brief.states
          : statesMentioned(text, US_STATE_NAMES);
    const manyStates =
      intent.kind !== 'place' &&
      (states.length >= 2 || (brief.wantsIdeas && states.length >= 1));
    if (manyStates) {
      intent.kind = 'browse';
      intent.near = null;
    }
    const places = highway
      ? { from: hwFrom, to: hwTo, near: null }
      : nearOverride
        ? { from: null, to: null, near }
        : manyStates
          ? { from: null, to: null, near: null }
          : { from, to, near };

    void this.analytics.track({
      eventType: UserEventType.smart_search,
      actorId: userId,
      data: {
        text: text.slice(0, 300),
        kind: intent.kind,
        category: intent.category,
        readBy: ai ? 'ai' : 'rules',
        from: intent.from,
        to: intent.to,
        near: intent.near,
        horses: intent.horses,
        people: intent.people,
        date: intent.date,
      },
    });

    return {
      text,
      intent,
      readBy: ai ? 'ai' : 'rules',
      places,
      highway,
      states: manyStates ? states : [],
      // "Where could we go…", or "a getaway near the beach" with no place
      // named: ask the trip questions rather than list what's nearby.
      brief,
      openEnded:
        manyStates ||
        (brief.wantsIdeas && !highway && intent.kind !== 'route' && !near) ||
        (!highway &&
          !from &&
          !to &&
          !near &&
          (isOpenEnded(text) ||
            funFromNotes(text).some(
              (f) => f === 'beach' || f === 'mountains' || f === 'ranch',
            ))),
    };
  }

  /** A signed-in rider's saved home, when they haven't shared where they are. */
  private async homeOf(userId: string | null): Promise<PlaceBias | null> {
    if (!userId) return null;
    try {
      const u = await this.userRepo.findOne({
        where: { id: userId },
        select: { id: true, addressLatitude: true, addressLongitude: true },
      });
      return u?.addressLatitude != null && u.addressLongitude != null
        ? { latitude: u.addressLatitude, longitude: u.addressLongitude }
        : null;
    } catch {
      return null;
    }
  }

  /** Three curated trips from the trip-chat answers. */
  async recommend(
    body: RecommendTripBodyDto,
    userId: string | null,
  ): Promise<TripRecommendations> {
    const here =
      body.latitude !== undefined && body.longitude !== undefined
        ? { latitude: body.latitude, longitude: body.longitude }
        : await this.homeOf(userId);
    const parsedToday = body.today ? new Date(`${body.today}T12:00:00Z`) : null;
    const today =
      parsedToday && !Number.isNaN(parsedToday.getTime())
        ? parsedToday
        : new Date();
    // Picked states: anywhere within them, however far from home.
    if (body.states?.length) body = { ...body, distance: 'anywhere' };
    const candidates = await this.candidates(body, here);
    let trips = buildTrips(candidates, body, today);
    // Nothing that close: widen once rather than come back empty.
    if (trips.length === 0 && body.distance && body.distance !== 'anywhere') {
      const wider = await this.candidates(
        { ...body, distance: 'anywhere' },
        here,
      );
      trips = buildTrips(wider, { ...body, distance: 'anywhere' }, today);
    }

    void this.analytics.track({
      eventType: UserEventType.smart_search,
      actorId: userId,
      data: {
        kind: 'recommend',
        when: body.when,
        length: body.length,
        horses: body.horses,
        horseCount: body.horseCount,
        distance: body.distance,
        fun: body.fun,
        who: body.who,
        notes: body.notes?.slice(0, 300),
        trips: trips.length,
      },
    });
    return { from: here, trips };
  }

  private async candidates(
    a: RecommendTripBodyDto,
    here: PlaceBias | null,
  ): Promise<Candidate[]> {
    const point =
      'ST_SetSRID(ST_MakePoint(property.longitude, property.latitude), 4326)::geography';
    const qb = this.propertyRepo
      .createQueryBuilder('property')
      .innerJoin(
        'listings',
        'listing',
        "listing.property_id = property.id AND listing.status = 'published'",
      )
      .select('property.id', 'id')
      .addSelect('property.title', 'title')
      .addSelect('property.description', 'description')
      .addSelect('property.city', 'city')
      .addSelect('property.state', 'state')
      .addSelect('property.latitude', 'latitude')
      .addSelect('property.longitude', 'longitude')
      .addSelect('property.country', 'country')
      .addSelect('property.listingCategory', 'listing_category')
      .addSelect('property.isPremiumExperience', 'is_premium')
      .addSelect('property.basePrice', 'base_price')
      .addSelect('property.pricing', 'pricing')
      .addSelect('property.availabilityType', 'availability_type')
      .addSelect('property.seasonStart', 'season_start')
      .addSelect('property.seasonEnd', 'season_end')
      .addSelect('property.seasonRecurring', 'season_recurring')
      .addSelect(`property.amenities ->> 'bigRigFriendly' = 'true'`, 'big_rig')
      .addSelect(
        `(property.amenities ->> 'horseAvailability' IN ('host_provides', 'host_provided', 'both')
          OR property.amenities ->> 'horseProvided' = 'true')`,
        'horses_provided',
      )
      .addSelect('property.aiTraits', 'ai_traits')
      .addSelect(
        `(SELECT m.url FROM property_media m
           WHERE m.property_id = property.id AND m.media_type = 'photo'
           ORDER BY m.is_cover DESC, m.display_order ASC LIMIT 1)`,
        'cover_image',
      )
      .where("property.status = 'active'")
      .andWhere('property.deletedAt IS NULL')
      .andWhere('property.listingCategory IN (:...cats)', {
        cats: categoriesFor(a),
      });
    if (here) {
      qb.addSelect(
        `ST_Distance(${point}, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)::float`,
        'meters',
      ).setParameters({ lat: here.latitude, lng: here.longitude });
      const max = maxMilesFor(a);
      if (max !== null)
        qb.andWhere(
          'property.latitude IS NOT NULL AND property.longitude IS NOT NULL',
        ).andWhere(
          `ST_DWithin(${point}, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :meters)`,
          { meters: max * METERS_PER_MILE },
        );
    } else if (a.distance !== 'anywhere') {
      // Without knowing where they are, "close" can't be measured: stay in the US.
      qb.andWhere(
        "UPPER(COALESCE(property.country, 'US')) IN ('US', 'USA', 'UNITED STATES')",
      );
    }
    if (a.pets) qb.andWhere(NO_PETS_RULE_SQL);
    if (a.states?.length)
      qb.andWhere('UPPER(property.state) IN (:...states)', {
        states: a.states.map((x) => x.toUpperCase()),
      });
    if (a.horses === 'theirs')
      qb.andWhere(
        `(property.amenities ->> 'horseAvailability' IN ('host_provides', 'host_provided', 'both')
          OR property.amenities ->> 'horseProvided' = 'true'
          OR property.aiTraits ->> 'horsesProvided' = 'true')`,
      );
    if (a.horses === 'own' && a.horseCount && a.horseCount > 1)
      qb.andWhere(
        `(property.listingCategory <> 'horse_accommodation'
          OR COALESCE(GREATEST(property.numberOfStalls, property.numberOfHorses), 99) >= :hc)`,
        { hc: a.horseCount },
      );
    const people =
      a.who === 'family'
        ? 3
        : a.who === 'friends'
          ? 3
          : a.who === 'partner'
            ? 2
            : 1;
    if (people > 1)
      qb.andWhere(
        `(property.listingCategory = 'horse_accommodation' OR property.guestCapacity IS NULL OR property.guestCapacity >= :people)`,
        { people },
      );
    const rows = await qb.limit(600).getRawMany<{
      id: string;
      title: string;
      description: string | null;
      city: string | null;
      state: string | null;
      country: string | null;
      listing_category: string | null;
      is_premium: boolean | null;
      base_price: string | number | null;
      pricing: unknown;
      availability_type: string | null;
      season_start: string | Date | null;
      season_end: string | Date | null;
      season_recurring: boolean | null;
      big_rig: boolean | null;
      horses_provided: boolean | null;
      cover_image: string | null;
      ai_traits: unknown;
      meters?: number | null;
      latitude: string | number | null;
      longitude: string | number | null;
    }>();
    const iso = (d: string | Date | null) =>
      d === null
        ? null
        : typeof d === 'string'
          ? d.slice(0, 10)
          : d.toISOString().slice(0, 10);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      city: r.city,
      state: r.state,
      country: r.country,
      listingCategory: r.listing_category,
      isPremium: r.is_premium === true,
      horsesProvided: r.horses_provided === true,
      bigRig: r.big_rig === true,
      basePrice: r.base_price === null ? null : Number(r.base_price),
      priceUnit: priceUnit(r.pricing),
      coverImage: r.cover_image,
      miles:
        r.meters === undefined || r.meters === null
          ? null
          : r.meters / METERS_PER_MILE,
      availabilityType: r.availability_type,
      seasonStart: iso(r.season_start),
      seasonEnd: iso(r.season_end),
      seasonRecurring: r.season_recurring !== false,
      latitude: r.latitude === null ? null : Number(r.latitude),
      longitude: r.longitude === null ? null : Number(r.longitude),
      traits: readTraits(r.ai_traits),
    }));
  }

  async planTrip(body: TripPlanBodyDto): Promise<TripPlan> {
    const route = await this.routePlanner.plan([
      { lat: body.from.latitude, lng: body.from.longitude },
      ...(body.via ?? []).map((v) => ({ lat: v.latitude, lng: v.longitude })),
      { lat: body.to.latitude, lng: body.to.longitude },
    ]);
    const hoursPerDay = body.hoursPerDay ?? DEFAULT_HOURS_PER_DAY;
    const coords = (route.geometry as { coordinates: Array<[number, number]> })
      .coordinates;
    const points = nightStops(coords, route.durationSeconds, hoursPerDay);

    const nights = await Promise.all(
      points.map(async (p): Promise<TripNight> => {
        const [label, found, fairgroundsNearby] = await Promise.all([
          reverseGeocode(p.latitude, p.longitude),
          this.stopsNear(
            p.latitude,
            p.longitude,
            OVERNIGHT_CATEGORIES,
            !!body.bigRig,
            !!body.pets,
          ),
          this.fairgroundsNear(p.latitude, p.longitude, NIGHT_RADIUS_MILES[0]),
        ]);
        return {
          night: p.night,
          date: body.date ? addDays(body.date, p.night - 1) : null,
          label,
          latitude: p.latitude,
          longitude: p.longitude,
          milesFromStart: p.miles,
          searchedMiles: found.searchedMiles,
          stops: found.stops,
          fairgroundsNearby,
        };
      }),
    );
    // Where you sleep when you arrive: horse stays and people stays, not day rides.
    const arrival = await this.stopsNear(
      body.to.latitude,
      body.to.longitude,
      OVERNIGHT_CATEGORIES,
      !!body.bigRig,
      !!body.pets,
    );

    return {
      from: body.from,
      to: body.to,
      miles: Math.round(route.distanceMeters / METERS_PER_MILE),
      path: thinPath(coords, 400),
      along: await this.stopsAlong(
        thinPath(coords, 300),
        !!body.bigRig,
        !!body.pets,
      ),
      driveHours: Math.round((route.durationSeconds / 3600) * 10) / 10,
      hoursPerDay,
      nights,
      arrival: {
        date: body.date ? addDays(body.date, points.length) : null,
        stops: arrival.stops,
        searchedMiles: arrival.searchedMiles,
      },
    };
  }

  /** Overnight stays within 30 miles of the road, ordered by where you reach them. */
  private async stopsAlong(
    path: Array<[number, number]>,
    bigRigFirst: boolean,
    pets = false,
  ): Promise<StopCard[]> {
    if (path.length < 2) return [];
    const wkt = `LINESTRING(${path.map(([lat, lng]) => `${lng} ${lat}`).join(',')})`;
    const point =
      'ST_SetSRID(ST_MakePoint(property.longitude, property.latitude), 4326)';
    const line = 'ST_GeomFromText(:wkt, 4326)';
    try {
      const rows = await this.propertyRepo
        .createQueryBuilder('property')
        .innerJoin(
          'listings',
          'listing',
          "listing.property_id = property.id AND listing.status = 'published'",
        )
        .select('property.id', 'id')
        .addSelect('property.title', 'title')
        .addSelect('property.city', 'city')
        .addSelect('property.state', 'state')
        .addSelect('property.latitude', 'latitude')
        .addSelect('property.longitude', 'longitude')
        .addSelect('property.basePrice', 'base_price')
        .addSelect('property.pricing', 'pricing')
        .addSelect('property.listingCategory', 'listing_category')
        .addSelect(
          `property.amenities ->> 'bigRigFriendly' = 'true'`,
          'big_rig',
        )
        .addSelect(
          `(SELECT m.url FROM property_media m
             WHERE m.property_id = property.id AND m.media_type = 'photo'
             ORDER BY m.is_cover DESC, m.display_order ASC LIMIT 1)`,
          'cover_image',
        )
        .addSelect(
          `ST_Distance(${point}::geography, ${line}::geography)::float`,
          'meters',
        )
        .addSelect(`ST_LineLocatePoint(${line}, ${point})`, 'position')
        .where("property.status = 'active'")
        .andWhere('property.deletedAt IS NULL')
        .andWhere(
          'property.latitude IS NOT NULL AND property.longitude IS NOT NULL',
        )
        .andWhere('property.listingCategory IN (:...cats)', {
          cats: OVERNIGHT_CATEGORIES,
        })
        .andWhere(pets ? NO_PETS_RULE_SQL : 'TRUE')
        .andWhere(
          `ST_DWithin(${point}::geography, ${line}::geography, :meters)`,
          {
            meters: ALONG_MILES * METERS_PER_MILE,
          },
        )
        .setParameter('wkt', wkt)
        .orderBy('position', 'ASC')
        .limit(30)
        .getRawMany<{
          id: string;
          title: string;
          city: string | null;
          state: string | null;
          latitude: string | number | null;
          longitude: string | number | null;
          base_price: string | number | null;
          pricing: unknown;
          listing_category: string | null;
          big_rig: boolean | null;
          cover_image: string | null;
          meters: number;
        }>();
      const seen = new Set<string>();
      const stops = rows
        .filter((r) => !seen.has(r.id) && !!seen.add(r.id))
        .map((r) => ({
          id: r.id,
          title: r.title,
          city: r.city,
          state: r.state,
          coverImage: r.cover_image,
          basePrice: r.base_price === null ? null : Number(r.base_price),
          priceUnit: priceUnit(r.pricing),
          listingCategory: r.listing_category,
          milesAway: Math.round(r.meters / METERS_PER_MILE),
          bigRigFriendly: r.big_rig === true,
          latitude: r.latitude === null ? null : Number(r.latitude),
          longitude: r.longitude === null ? null : Number(r.longitude),
        }));
      return bigRigFirst
        ? [
            ...stops.filter((x) => x.bigRigFriendly),
            ...stops.filter((x) => !x.bigRigFriendly),
          ]
        : stops;
    } catch (e) {
      this.logger.warn(`stops along the road failed: ${(e as Error).message}`);
      return [];
    }
  }

  private async stopsNear(
    latitude: number,
    longitude: number,
    categories: string[] | null,
    bigRigFirst: boolean,
    pets = false,
  ): Promise<{ stops: StopCard[]; searchedMiles: number }> {
    let searchedMiles = NIGHT_RADIUS_MILES[0];
    for (const miles of NIGHT_RADIUS_MILES) {
      searchedMiles = miles;
      const stops = await this.queryStops(
        latitude,
        longitude,
        miles,
        categories,
        bigRigFirst,
        pets,
      );
      if (stops.length > 0) return { stops, searchedMiles };
    }
    return { stops: [], searchedMiles };
  }

  private async queryStops(
    latitude: number,
    longitude: number,
    miles: number,
    categories: string[] | null,
    bigRigFirst: boolean,
    pets = false,
  ): Promise<StopCard[]> {
    const point =
      'ST_SetSRID(ST_MakePoint(property.longitude, property.latitude), 4326)::geography';
    const here = 'ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography';
    const qb = this.propertyRepo
      .createQueryBuilder('property')
      .innerJoin(
        'listings',
        'listing',
        "listing.property_id = property.id AND listing.status = 'published'",
      )
      .select('property.id', 'id')
      .addSelect('property.title', 'title')
      .addSelect('property.city', 'city')
      .addSelect('property.state', 'state')
      .addSelect('property.latitude', 'latitude')
      .addSelect('property.longitude', 'longitude')
      .addSelect('property.basePrice', 'base_price')
      .addSelect('property.pricing', 'pricing')
      .addSelect('property.listingCategory', 'listing_category')
      .addSelect(`property.amenities ->> 'bigRigFriendly' = 'true'`, 'big_rig')
      .addSelect(
        `(SELECT m.url FROM property_media m
           WHERE m.property_id = property.id AND m.media_type = 'photo'
           ORDER BY m.is_cover DESC, m.display_order ASC LIMIT 1)`,
        'cover_image',
      )
      .addSelect(`ST_Distance(${point}, ${here})::float`, 'meters')
      .where("property.status = 'active'")
      .andWhere('property.deletedAt IS NULL')
      .andWhere(
        'property.latitude IS NOT NULL AND property.longitude IS NOT NULL',
      )
      .andWhere(`ST_DWithin(${point}, ${here}, :meters)`)
      .setParameters({
        lat: latitude,
        lng: longitude,
        meters: miles * METERS_PER_MILE,
      });
    if (categories)
      qb.andWhere('property.listingCategory IN (:...cats)', {
        cats: categories,
      });
    if (pets) qb.andWhere(NO_PETS_RULE_SQL);
    if (bigRigFirst)
      qb.orderBy('big_rig', 'DESC', 'NULLS LAST').addOrderBy('meters', 'ASC');
    else qb.orderBy('meters', 'ASC');
    const rows = await qb.limit(STOP_LIMIT).getRawMany<{
      id: string;
      title: string;
      city: string | null;
      state: string | null;
      base_price: string | number | null;
      pricing: unknown;
      listing_category: string | null;
      big_rig: boolean | null;
      cover_image: string | null;
      meters: number;
      latitude: string | number | null;
      longitude: string | number | null;
    }>();
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      city: r.city,
      state: r.state,
      coverImage: r.cover_image,
      basePrice: r.base_price === null ? null : Number(r.base_price),
      priceUnit: priceUnit(r.pricing),
      listingCategory: r.listing_category,
      milesAway: Math.round(r.meters / METERS_PER_MILE),
      bigRigFriendly: r.big_rig === true,
      latitude: r.latitude === null ? null : Number(r.latitude),
      longitude: r.longitude === null ? null : Number(r.longitude),
    }));
  }

  private async fairgroundsNear(
    latitude: number,
    longitude: number,
    miles: number,
  ): Promise<number> {
    try {
      return await this.fairgroundRepo
        .createQueryBuilder('f')
        .where('f.published = true')
        .andWhere('f.location IS NOT NULL')
        .andWhere(
          'ST_DWithin(f.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :meters)',
          {
            lat: latitude,
            lng: longitude,
            meters: miles * METERS_PER_MILE,
          },
        )
        .getCount();
    } catch (e) {
      this.logger.warn(`fairgrounds lookup failed: ${(e as Error).message}`);
      return 0;
    }
  }
}

/** Every nth point of a [lng, lat] line, as [lat, lng], ends kept. */
export function thinPath(
  coords: Array<[number, number]>,
  max: number,
): Array<[number, number]> {
  if (coords.length === 0) return [];
  const step = Math.max(1, Math.ceil(coords.length / max));
  const out: Array<[number, number]> = [];
  for (let i = 0; i < coords.length; i += step)
    out.push([coords[i][1], coords[i][0]]);
  const last = coords[coords.length - 1];
  const tail = out[out.length - 1];
  if (tail[0] !== last[1] || tail[1] !== last[0]) out.push([last[1], last[0]]);
  return out;
}

const STATE_NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATE_NAMES).map(([code, name]) => [
    name.toLowerCase(),
    code,
  ]),
);

/** "through MO", "in Missouri", "across Kansas" → the state's code. */
/** A town or city, not a whole state. */
export function isTown(p: GeocodedPlace): boolean {
  return p.label.includes(',');
}

/** Two-letter state of a place: "Florence, SC" → SC, "South Carolina" → SC. */
export function stateOfPlace(p: GeocodedPlace): string | null {
  const parts = p.label.split(',').map((x) => x.trim());
  const last = parts[parts.length - 1];
  if (/^[A-Z]{2}$/.test(last) && US_STATE_NAMES[last]) return last;
  return STATE_NAME_TO_CODE[last.toLowerCase()] ?? null;
}

/** The state they're heading for: "a stop somewhere in South Carolina", "into GA". */
export function destStateIn(text: string): string | null {
  const names = Object.keys(STATE_NAME_TO_CODE)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const m = text
    .toLowerCase()
    .match(
      new RegExp(
        `\\b(?:to|into|toward|towards|(?:stop|stay|place|spot|somewhere|stalls?|layover|overnight)(?:\\s+\\w+){0,3}?\\s+in)\\s+(${names})\\b`,
      ),
    );
  return m ? STATE_NAME_TO_CODE[m[1]] : null;
}

export function stateIn(text: string): string | null {
  const names = Object.keys(STATE_NAME_TO_CODE)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const byName = text
    .toLowerCase()
    .match(
      new RegExp(
        `\\b(?:through|thru|in|across|crossing|into|out of)\\s+(${names})\\b`,
      ),
    );
  if (byName) return STATE_NAME_TO_CODE[byName[1]];
  // Two-letter codes only when written in capitals ("through MO", not "in me").
  const byCode = text.match(
    /\b(?:through|thru|in|across|crossing|into|out of)\s+([A-Z]{2})\b/,
  );
  return byCode && US_STATE_NAMES[byCode[1]] ? byCode[1] : null;
}
