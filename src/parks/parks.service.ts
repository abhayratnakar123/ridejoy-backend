import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, IsNull, Repository, SelectQueryBuilder } from 'typeorm';
import { Park } from './entities/park.entity';
import { ParkPhoto } from './entities/park-photo.entity';
import { ParkAlert } from './entities/park-alert.entity';
import { ParkCampground } from './entities/park-campground.entity';
import { ParkPlace } from './entities/park-place.entity';
import { ParkWaterFeature } from './entities/park-water-feature.entity';
import { ParkThingToDo } from './entities/park-thing-to-do.entity';
import { ParkVisitorCenter } from './entities/park-visitor-center.entity';
import { ParkWebcam } from './entities/park-webcam.entity';
import { ParkTrail } from './entities/park-trail.entity';
import { ListParksQueryDto } from './dto/list-parks.query.dto';
import { RouteParksBodyDto } from './dto/route-parks.body.dto';
import { RoutePlannerService } from '../routing/route-planner.service';
import {
  findStateCode,
  isStateCodeInput,
  parsePlaceQuery,
  stateNamesFor,
  toStateCodes,
} from './us-states';

// ── Shared photo shape ────────────────────────────────────────────────────────
export interface PhotoDto {
  id: string;
  url: string | null;
  altText: string | null;
  caption: string | null;
  credit: string | null;
  sortOrder: number;
}

function toPhoto(p: ParkPhoto): PhotoDto {
  return {
    id: p.id,
    url: p.r2Path ?? p.npsSourceUrl,
    altText: p.altText,
    caption: p.caption,
    credit: p.credit,
    sortOrder: p.sortOrder,
  };
}

// ── List card shape ───────────────────────────────────────────────────────────
export interface ParkCard {
  id: string;
  parkCode: string;
  fullName: string;
  name: string | null;
  designation: string | null;
  description: string | null;
  states: string[];
  stateNames: string[];
  location: { lat: number; lng: number } | null;
  hasHorseActivity: boolean;
  hasHorseCamping: boolean;
  streetAddress: string | null;
  city: string | null;
  addresses: unknown | null;
  rideableTerrain: string | null;
  distance_miles?: number;
  photos: PhotoDto[];
}

function toCard(
  park: Park,
  photos: PhotoDto[],
  distanceMiles?: number,
): ParkCard {
  const card: ParkCard = {
    id: park.id,
    parkCode: park.parkCode,
    fullName: park.fullName,
    name: park.name,
    designation: park.designation,
    description: park.description,
    states: park.states,
    stateNames: stateNamesFor(park.states),
    location: park.location,
    hasHorseActivity: park.hasHorseActivity,
    hasHorseCamping: park.hasHorseCamping,
    streetAddress: park.streetAddress,
    city: park.city,
    addresses: park.addresses,
    rideableTerrain: park.xlEditorial?.rideableTerrain ?? null,
    photos,
  };
  if (distanceMiles !== undefined) card.distance_miles = distanceMiles;
  return card;
}

// ── Detail shape ──────────────────────────────────────────────────────────────
export interface CampgroundsSummary {
  count: number;
  total_horse_sites: number;
}

export interface TrailSummary {
  count: number;
  total_miles: number;
  horse_friendly_count: number;
}

export interface ParkDetail {
  id: string;
  parkCode: string;
  fullName: string;
  name: string | null;
  designation: string | null;
  description: string | null;
  states: string[];
  stateNames: string[];
  location: { lat: number; lng: number } | null;
  boundary: unknown | null;
  hasHorseActivity: boolean;
  hasHorseCamping: boolean;
  streetAddress: string | null;
  city: string | null;
  primaryUrl: string | null;
  secondaryUrl: string | null;
  directionsInfo: string | null;
  directionsUrl: string | null;
  weatherInfo: string | null;
  npsUrl: string | null;
  operatingHours: unknown | null;
  contacts: unknown | null;
  entranceFees: unknown | null;
  entrancePasses: unknown | null;
  activities: unknown | null;
  topics: unknown | null;
  editorial: Park['xlEditorial'];
  photos: PhotoDto[];
  alerts: ParkAlert[];
  campgrounds_summary: CampgroundsSummary;
  trail_summary: TrailSummary;
}

function toDetail(
  park: Park,
  photos: PhotoDto[],
  alerts: ParkAlert[],
  campgrounds_summary: CampgroundsSummary,
  trail_summary: TrailSummary,
): ParkDetail {
  return {
    id: park.id,
    parkCode: park.parkCode,
    fullName: park.fullName,
    name: park.name,
    designation: park.designation,
    description: park.description,
    states: park.states,
    stateNames: stateNamesFor(park.states),
    location: park.location,
    boundary: park.boundary,
    hasHorseActivity: park.hasHorseActivity,
    hasHorseCamping: park.hasHorseCamping,
    streetAddress: park.streetAddress,
    city: park.city,
    primaryUrl: park.xlPrimaryUrl,
    secondaryUrl: park.xlSecondaryUrl,
    directionsInfo: park.directionsInfo,
    directionsUrl: park.directionsUrl,
    weatherInfo: park.weatherInfo,
    npsUrl: park.npsUrl,
    operatingHours: park.operatingHours,
    contacts: park.contacts,
    entranceFees: park.entranceFees,
    entrancePasses: park.entrancePasses,
    activities: park.activities,
    topics: park.topics,
    editorial: park.xlEditorial,
    photos,
    alerts,
    campgrounds_summary,
    trail_summary,
  };
}

// ── List result ───────────────────────────────────────────────────────────────
export interface ParksListResult {
  data: ParkCard[];
  next_cursor: string | null;
}

// ── List-query SELECT columns (no internal/heavy fields) ─────────────────────
const LIST_SELECT: Array<`p.${string}`> = [
  'p.id',
  'p.parkCode',
  'p.fullName',
  'p.name',
  'p.designation',
  'p.description',
  'p.states',
  'p.location',
  'p.hasHorseActivity',
  'p.hasHorseCamping',
  'p.streetAddress',
  'p.city',
  'p.addresses',
  'p.xlEditorial',
];

/** The park filters `GET /parks` and `POST /parks/route` have in common. */
type ParkFilters = Pick<
  ListParksQueryDto,
  | 'state'
  | 'q'
  | 'has_horse_camping'
  | 'has_horse_trails'
  | 'min_rideable_miles'
  | 'max_rideable_miles'
>;

/** Narrows a `parks p` query. One definition so the list and the route agree. */
function applyParkFilters(qb: SelectQueryBuilder<Park>, q: ParkFilters): void {
  if (q.state?.length) {
    // Accept either codes ("WI") or full names ("Wisconsin") — normalize to
    // the codes stored on the park before the array-overlap match.
    qb.andWhere('p.states && :states', { states: toStateCodes(q.state) });
  }
  // "Craig, Colorado" → the state narrows, "Craig" is the text searched.
  const { place: term, stateCodes: placeStates } = parsePlaceQuery(
    q.q?.trim() ?? '',
  );
  if (placeStates) {
    qb.andWhere('p.states && :placeStates', { placeStates });
  }
  if (term) {
    const textClause = `LOWER(p.full_name) LIKE :q OR LOWER(p.city) LIKE :q OR LOWER(p.street_address) LIKE :q OR LOWER(p.addresses::text) LIKE :q`;
    const stateClause = ':qState = ANY(p.states)';
    const qState = findStateCode(term);
    if (qState && isStateCodeInput(term)) {
      // A bare code ("NY", "OR") means the state; as a substring it would
      // also hit "canyon", "pony"… and JSON keys in `addresses`.
      qb.andWhere(stateClause, { qState });
    } else if (qState) {
      // A full name can also be a city or part of a park name ("Washington"),
      // so match either.
      qb.andWhere(`(${textClause} OR ${stateClause})`, {
        q: `%${term.toLowerCase()}%`,
        qState,
      });
    } else {
      qb.andWhere(`(${textClause})`, { q: `%${term.toLowerCase()}%` });
    }
  }
  if (q.has_horse_camping !== undefined) {
    // Use literal SQL booleans — TypeORM drops boolean false in parameterized queries
    qb.andWhere(
      q.has_horse_camping
        ? 'p.has_horse_camping = true'
        : 'p.has_horse_camping = false',
    );
  }
  if (q.has_horse_trails !== undefined) {
    const sub =
      'EXISTS (SELECT 1 FROM park_trails t WHERE t.park_id = p.id AND t.horse_friendly = true AND t.is_active = true)';
    qb.andWhere(q.has_horse_trails ? sub : `NOT ${sub}`);
  }
  // Rideable terrain range — extracts the first number from strings like "7 miles", "40-60 miles"
  // Only matches parks whose rideableTerrain field contains "mile" (skips acre-based values)
  if (
    q.min_rideable_miles !== undefined ||
    q.max_rideable_miles !== undefined
  ) {
    const rideExpr = `(p.xl_editorial->>'rideableTerrain')`;
    // REGEXP_MATCH returns a single array (not a set), safe to use in WHERE
    const numExpr = `(REGEXP_MATCH(${rideExpr}, '(\\d+(?:\\.\\d+)?)'))[1]::numeric`;
    qb.andWhere(`${rideExpr} ILIKE '%mile%'`);
    if (q.min_rideable_miles !== undefined) {
      qb.andWhere(`${numExpr} >= :minMiles`, {
        minMiles: q.min_rideable_miles,
      });
    }
    if (q.max_rideable_miles !== undefined) {
      qb.andWhere(`${numExpr} <= :maxMiles`, {
        maxMiles: q.max_rideable_miles,
      });
    }
  }
}

@Injectable()
export class ParksService {
  constructor(
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    @InjectRepository(ParkPhoto) private readonly photos: Repository<ParkPhoto>,
    @InjectRepository(ParkAlert) private readonly alerts: Repository<ParkAlert>,
    @InjectRepository(ParkCampground)
    private readonly campgrounds: Repository<ParkCampground>,
    @InjectRepository(ParkPlace) private readonly places: Repository<ParkPlace>,
    @InjectRepository(ParkWaterFeature)
    private readonly waterFeatures: Repository<ParkWaterFeature>,
    @InjectRepository(ParkThingToDo)
    private readonly thingsToDo: Repository<ParkThingToDo>,
    @InjectRepository(ParkVisitorCenter)
    private readonly visitorCenters: Repository<ParkVisitorCenter>,
    @InjectRepository(ParkWebcam)
    private readonly webcams: Repository<ParkWebcam>,
    @InjectRepository(ParkTrail) private readonly trails: Repository<ParkTrail>,
    private readonly routePlanner: RoutePlannerService,
  ) {}

  async list(q: ListParksQueryDto): Promise<ParksListResult> {
    const limit = q.limit ?? 24;
    const hasGeo = q.near_lat !== undefined && q.near_lng !== undefined;

    if (q.radius !== undefined && !hasGeo) {
      throw new BadRequestException('radius requires near_lat and near_lng');
    }

    const qb = this.parks
      .createQueryBuilder('p')
      .select(LIST_SELECT)
      .where(
        'p.is_active = true AND p.archived_at IS NULL AND p.xl_approved = true AND p.xl_editorial IS NOT NULL',
      )
      .limit(limit + 1);

    // ── Geo filter & distance ─────────────────────────────────────────────
    if (hasGeo) {
      const radiusMeters = (q.radius ?? 50) * 1609.34;
      qb.andWhere(
        `ST_DWithin(p.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :radiusMeters)`,
        { lng: q.near_lng, lat: q.near_lat, radiusMeters },
      );
      qb.addSelect(
        `ROUND((ST_Distance(p.location, ST_SetSRID(ST_MakePoint(:distLng, :distLat), 4326)::geography) / 1609.34)::numeric, 1)`,
        'distance_miles',
      );
      // Exact, for the nearest-first page cursor.
      qb.addSelect(
        `ST_Distance(p.location, ST_SetSRID(ST_MakePoint(:distLng, :distLat), 4326)::geography)`,
        'distance_m',
      );
      qb.setParameter('distLng', q.near_lng);
      qb.setParameter('distLat', q.near_lat);
    }

    // Newest first unless the caller asks otherwise, so a freshly added park
    // shows up at the top.
    const sort = q.sort ?? 'newest';
    if (sort === 'distance' && hasGeo) {
      qb.orderBy(
        `ST_Distance(p.location, ST_SetSRID(ST_MakePoint(:distLng, :distLat), 4326)::geography)`,
        'ASC',
      ).addOrderBy('p.id', 'ASC');
    } else if (sort === 'name') {
      qb.orderBy('p.full_name', 'ASC').addOrderBy('p.id', 'ASC');
    } else {
      qb.orderBy('p.created_at', 'DESC').addOrderBy('p.id', 'DESC');
    }

    // ── Optional filters ──────────────────────────────────────────────────
    applyParkFilters(qb, q);

    // ── Cursor pagination ─────────────────────────────────────────────────
    const byDistance = sort === 'distance' && hasGeo;
    if (q.cursor) {
      const [name, id] = Buffer.from(q.cursor, 'base64')
        .toString('utf8')
        .split('|');
      if (byDistance) {
        // Nearest-first pages carry the last row's distance (meters) instead of its name.
        qb.andWhere(
          `(ST_Distance(p.location, ST_SetSRID(ST_MakePoint(:distLng, :distLat), 4326)::geography), p.id) > (CAST(:curDist AS double precision), CAST(:id AS uuid))`,
          { curDist: Number(name) || 0, id },
        );
      } else if (sort === 'newest') {
        // Keyed off the row itself: a JS Date would drop created_at's microseconds.
        qb.andWhere(
          '(p.created_at, p.id) < (SELECT c.created_at, c.id FROM parks c WHERE c.id = CAST(:id AS uuid))',
          { id },
        );
      } else {
        qb.andWhere('(p.full_name, p.id) > (:name, :id)', { name, id });
      }
    }

    // ── Execute ───────────────────────────────────────────────────────────
    let parks: Park[];
    let rawRows: Record<string, any>[] = [];

    if (hasGeo) {
      const { entities, raw } = await qb.getRawAndEntities();
      parks = entities;
      rawRows = raw;
    } else {
      parks = await qb.getMany();
    }

    const hasMore = parks.length > limit;
    parks = hasMore ? parks.slice(0, limit) : parks;
    rawRows = hasMore ? rawRows.slice(0, limit) : rawRows;

    // ── Batch-fetch up to 5 photos per park ──────────────────────────────
    const ids = parks.map((p) => p.id);
    const photosByPark = new Map<string, ParkPhoto[]>();
    if (ids.length) {
      const photoRows = await this.photos
        .createQueryBuilder('ph')
        .select([
          'ph.id',
          'ph.parkId',
          'ph.r2Path',
          'ph.npsSourceUrl',
          'ph.altText',
          'ph.caption',
          'ph.credit',
          'ph.sortOrder',
        ])
        .where('ph.park_id IN (:...ids)', { ids })
        .orderBy('ph.park_id', 'ASC')
        // Admin-uploaded photos (r2_path IS NOT NULL) always appear before NPS photos
        .addOrderBy('CASE WHEN ph.r2_path IS NOT NULL THEN 0 ELSE 1 END', 'ASC')
        .addOrderBy('ph.sort_order', 'ASC')
        .getMany();
      for (const ph of photoRows) {
        const list = photosByPark.get(ph.parkId) ?? [];
        if (list.length < 5) {
          list.push(ph);
          photosByPark.set(ph.parkId, list);
        }
      }
    }

    const data: ParkCard[] = parks.map((park, i) => {
      const photos = (photosByPark.get(park.id) ?? []).map(toPhoto);
      const distRaw = rawRows[i]?.distance_miles;
      const dist = distRaw != null ? parseFloat(distRaw) : undefined;
      return toCard(park, photos, dist);
    });

    const last = data[data.length - 1];
    const lastMetersRaw = byDistance
      ? rawRows[data.length - 1]?.distance_m
      : undefined;
    const lastMeters = lastMetersRaw != null ? String(lastMetersRaw) : null;
    const next_cursor = hasMore
      ? Buffer.from(
          `${lastMeters !== null ? lastMeters : last.fullName}|${last.id}`,
        ).toString('base64')
      : null;

    return { data, next_cursor };
  }

  async detail(parkCode: string): Promise<ParkDetail> {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);

    const [photoRows, alertRows, campgroundsRaw, trailsRaw] = await Promise.all(
      [
        this.photos.find({
          where: { parkId: park.id },
          order: { sortOrder: 'ASC' },
        }),
        this.alerts.find({
          where: { parkId: park.id, isActive: true },
          order: { lastIndexedAt: { direction: 'DESC', nulls: 'LAST' } },
        }),
        this.campgrounds
          .createQueryBuilder('c')
          .select('COUNT(*)', 'count')
          .addSelect('COALESCE(SUM(c.horse_sites), 0)', 'total_horse_sites')
          .where('c.park_id = :parkId AND c.is_active = true', {
            parkId: park.id,
          })
          .getRawOne<{ count: string; total_horse_sites: string }>(),
        this.trails
          .createQueryBuilder('t')
          .select('COUNT(*)', 'count')
          .addSelect('COALESCE(SUM(t.length_meters), 0)', 'total_meters')
          .addSelect(
            'COUNT(*) FILTER (WHERE t.horse_friendly = true)',
            'horse_count',
          )
          .where('t.park_id = :parkId AND t.is_active = true', {
            parkId: park.id,
          })
          .getRawOne<{
            count: string;
            total_meters: string;
            horse_count: string;
          }>(),
      ],
    );

    const campgrounds_summary: CampgroundsSummary = {
      count: parseInt(campgroundsRaw?.count ?? '0', 10),
      total_horse_sites: parseInt(campgroundsRaw?.total_horse_sites ?? '0', 10),
    };
    const trail_summary: TrailSummary = {
      count: parseInt(trailsRaw?.count ?? '0', 10),
      total_miles:
        Math.round(
          (parseInt(trailsRaw?.total_meters ?? '0', 10) / 1609.34) * 10,
        ) / 10,
      horse_friendly_count: parseInt(trailsRaw?.horse_count ?? '0', 10),
    };

    return toDetail(
      park,
      photoRows.map(toPhoto),
      alertRows,
      campgrounds_summary,
      trail_summary,
    );
  }

  async listCampgrounds(parkCode: string): Promise<ParkCampground[]> {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    return this.campgrounds.find({
      where: { parkId: park.id, isActive: true },
      order: { name: 'ASC' },
    });
  }

  async listTrails(
    parkCode: string,
    opts: { horseOnly?: boolean } = {},
  ): Promise<ParkTrail[]> {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    const qb = this.trails
      .createQueryBuilder('t')
      .where('t.park_id = :parkId AND t.is_active = true', { parkId: park.id })
      .orderBy('t.length_meters', 'DESC');
    if (opts.horseOnly) qb.andWhere('t.horse_friendly = true');
    return qb.getMany();
  }

  async listPoisAndWater(
    parkCode: string,
  ): Promise<
    Array<
      | { kind: 'poi'; data: ParkPlace }
      | { kind: 'water'; data: ParkWaterFeature }
    >
  > {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    const [pois, waters] = await Promise.all([
      this.places.find({
        where: { parkId: park.id, isActive: true },
        order: { title: 'ASC' },
      }),
      this.waterFeatures.find({
        where: { parkId: park.id, isActive: true },
        order: { name: 'ASC' },
      }),
    ]);
    return [
      ...pois.map((p) => ({ kind: 'poi' as const, data: p })),
      ...waters.map((w) => ({ kind: 'water' as const, data: w })),
    ];
  }

  async listThingsToDo(parkCode: string): Promise<ParkThingToDo[]> {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    return this.thingsToDo.find({
      where: { parkId: park.id, isActive: true },
      order: { title: 'ASC' },
    });
  }

  async listVisitorCenters(parkCode: string): Promise<ParkVisitorCenter[]> {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    return this.visitorCenters.find({
      where: { parkId: park.id, isActive: true },
      order: { name: 'ASC' },
    });
  }

  async listWebcams(parkCode: string): Promise<ParkWebcam[]> {
    const park = await this.parks.findOne({
      where: {
        parkCode,
        isActive: true,
        xlApproved: true,
        xlEditorial: Not(IsNull()),
      },
    });
    if (!park) throw new NotFoundException(`Park ${parkCode} not found`);
    return this.webcams.find({
      where: { parkId: park.id, isActive: true },
      order: { title: 'ASC' },
    });
  }

  async routeDiscovery(body: RouteParksBodyDto): Promise<{
    route: { type: 'LineString'; coordinates: [number, number][] };
    distance_miles: number;
    duration_minutes: number;
    parks: Array<{
      parkCode: string;
      fullName: string;
      designation: string | null;
      states: string[];
      stateNames: string[];
      location: { lat: number; lng: number };
      detour_miles: number;
      route_position: number;
    }>;
  }> {
    const route = await this.routePlanner.plan([
      body.from,
      ...(body.waypoints ?? []),
      body.to,
    ]);
    const buffer_meters = (body.buffer_miles ?? 50) * 1609.34;
    const routeJson = JSON.stringify(route.geometry);

    // Same visibility rule as `list()`, plus a location; the park filters are
    // the ones `GET /parks` applies, via the shared `applyParkFilters`.
    const qb = this.parks
      .createQueryBuilder('p')
      .select('p.park_code', 'park_code')
      .addSelect('p.full_name', 'full_name')
      .addSelect('p.designation', 'designation')
      .addSelect('p.states', 'states')
      .addSelect('ST_AsGeoJSON(p.location)::text', 'location')
      .addSelect(
        'ST_Distance(p.location, ST_GeomFromGeoJSON(:routeJson)::geography)::int',
        'detour_meters',
      )
      .addSelect(
        'ST_LineLocatePoint(ST_GeomFromGeoJSON(:routeJson)::geometry, ST_GeomFromGeoJSON(ST_AsGeoJSON(p.location)::text))::float',
        'route_pos',
      )
      .where(
        'p.is_active = true AND p.archived_at IS NULL AND p.xl_approved = true AND p.xl_editorial IS NOT NULL AND p.location IS NOT NULL',
      )
      .andWhere(
        'ST_DWithin(p.location, ST_GeomFromGeoJSON(:routeJson)::geography, :bufferMeters)',
      )
      .setParameters({ routeJson, bufferMeters: buffer_meters })
      .orderBy('route_pos', 'ASC');
    applyParkFilters(qb, body);

    const rows = await qb.getRawMany<{
      park_code: string;
      full_name: string;
      designation: string | null;
      states: string[];
      location: string;
      detour_meters: number;
      route_pos: number;
    }>();

    const parks = rows.map((row) => {
      const loc = JSON.parse(row.location) as { coordinates: [number, number] };
      return {
        parkCode: row.park_code,
        fullName: row.full_name,
        designation: row.designation,
        states: row.states,
        stateNames: stateNamesFor(row.states),
        location: { lat: loc.coordinates[1], lng: loc.coordinates[0] },
        detour_miles: Math.round((row.detour_meters / 1609.34) * 10) / 10,
        route_position: row.route_pos,
      };
    });

    return {
      route: route.geometry,
      distance_miles: Math.round((route.distanceMeters / 1609.34) * 10) / 10,
      duration_minutes: Math.round(route.durationSeconds / 60),
      parks,
    };
  }
}
