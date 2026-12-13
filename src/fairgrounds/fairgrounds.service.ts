import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository, SelectQueryBuilder } from 'typeorm';
import { findStateCode, isStateCodeInput, parsePlaceQuery, toStateCodes } from '../parks/us-states';
import { Fairground } from './entities/fairground.entity';
import { FairgroundArena } from './entities/fairground-arena.entity';
import { FairgroundEvent } from './entities/fairground-event.entity';
import { FairgroundPhoto } from './entities/fairground-photo.entity';
import { ListFairgroundsQueryDto } from './dto/list-fairgrounds.query.dto';
import { RouteFairgroundsBodyDto } from './dto/route-fairgrounds.body.dto';
import { RoutePlannerService } from '../routing/route-planner.service';
import {
  FairgroundCard,
  FairgroundDetail,
  FairgroundRouteCard,
  stateName,
  toDetail,
  toPhoto,
  todayIso,
} from './fairgrounds.mappers';

const METERS_PER_MILE = 1609.34;
const DEFAULT_RADIUS_MILES = 100;
/** A radius at or above this means "anywhere": no distance cap, still sorted nearest-first. */
const UNLIMITED_RADIUS_MILES = 500;
/** Photos per card: enough for a carousel, not the whole gallery. */
const CARD_PHOTOS = 5;

/** What travelers may see: published and not archived. */
const VISIBLE = 'f.published = true AND f.archived_at IS NULL';

function encodeOffset(offset: number): string {
  return Buffer.from(`o:${offset}`).toString('base64');
}

function decodeOffset(cursor?: string): number {
  if (!cursor) return 0;
  const decoded = Buffer.from(cursor, 'base64').toString('utf8');
  const n = Number(decoded.startsWith('o:') ? decoded.slice(2) : NaN);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/** The public fairgrounds API: published fairgrounds only. */
@Injectable()
export class FairgroundsService {
  constructor(
    @InjectRepository(Fairground) private readonly fairgrounds: Repository<Fairground>,
    @InjectRepository(FairgroundPhoto) private readonly photos: Repository<FairgroundPhoto>,
    @InjectRepository(FairgroundArena) private readonly arenas: Repository<FairgroundArena>,
    @InjectRepository(FairgroundEvent) private readonly events: Repository<FairgroundEvent>,
    private readonly routePlanner: RoutePlannerService,
  ) {}

  private applyFilters(
    qb: SelectQueryBuilder<Fairground>,
    q: Pick<ListFairgroundsQueryDto, 'state' | 'q' | 'near_lat' | 'near_lng' | 'radius'>,
  ) {
    if (q.state?.length) qb.andWhere('f.state IN (:...states)', { states: toStateCodes(q.state) });
    // "Craig, Colorado" → the state narrows, "Craig" is the text searched.
    const { place: text, stateCodes: placeStates } = parsePlaceQuery(q.q?.trim() ?? '');
    if (placeStates) {
      qb.andWhere('f.state IN (:...placeStates)', { placeStates });
    }
    if (text) {
      const textClause = 'LOWER(f.name) LIKE :term OR LOWER(f.city) LIKE :term';
      const qState = findStateCode(text);
      if (qState && isStateCodeInput(text)) {
        // A bare code ("NY", "OR") means the state; as a substring it would
        // also hit "Albany", "Canyon"…
        qb.andWhere('f.state = :qState', { qState });
      } else if (qState) {
        // A full name can also be a city or in a fairground's name, so match either.
        qb.andWhere(`(${textClause} OR f.state = :qState)`, {
          term: `%${text.toLowerCase()}%`,
          qState,
        });
      } else {
        qb.andWhere(`(${textClause})`, { term: `%${text.toLowerCase()}%` });
      }
    }
    const radius = q.radius ?? DEFAULT_RADIUS_MILES;
    if (q.near_lat !== undefined && q.near_lng !== undefined && radius < UNLIMITED_RADIUS_MILES) {
      qb.andWhere(
        'ST_DWithin(f.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :radiusMeters)',
        {
          lat: q.near_lat,
          lng: q.near_lng,
          radiusMeters: radius * METERS_PER_MILE,
        },
      );
    }
  }

  /**
   * Paged with an offset cursor, which stays right whichever way the list is
   * sorted (a name-keyed cursor skips and repeats rows under distance sort).
   */
  async list(q: ListFairgroundsQueryDto): Promise<{ data: FairgroundCard[]; next_cursor: string | null }> {
    const limit = q.limit ?? 24;
    const offset = decodeOffset(q.cursor);
    const near = q.near_lat !== undefined && q.near_lng !== undefined;
    const byDistance = near && q.sort !== 'name';

    const qb = this.fairgrounds.createQueryBuilder('f').where(VISIBLE);
    this.applyFilters(qb, q);
    if (near) {
      qb.addSelect(
        'ROUND((ST_Distance(f.location, ST_SetSRID(ST_MakePoint(:dLng, :dLat), 4326)::geography) / 1609.34)::numeric, 1)',
        'distance_miles',
      ).setParameters({ dLat: q.near_lat, dLng: q.near_lng });
    }
    qb.addSelect('(SELECT COUNT(*) FROM fairground_arenas a WHERE a.fairground_id = f.id)::int', 'arena_count');
    if (byDistance) qb.orderBy('distance_miles', 'ASC');
    else qb.orderBy('f.name', 'ASC');
    qb.addOrderBy('f.id', 'ASC').offset(offset).limit(limit + 1);

    const { entities, raw } = await qb.getRawAndEntities<{ distance_miles?: string; arena_count: number }>();
    const hasMore = entities.length > limit;
    const page = entities.slice(0, limit);
    const cards = await this.toCards(page, raw);
    const data = cards.map((card, i) => {
      const dist = raw[i]?.distance_miles;
      return dist != null ? { ...card, distance_miles: parseFloat(dist) } : card;
    });

    return { data, next_cursor: hasMore ? encodeOffset(offset + limit) : null };
  }

  /**
   * Published fairgrounds within `buffer_miles` of the driving route, in the
   * order the trip passes them. Mirrors `POST /parks/route`, and shares its
   * cached route, so a client searching both for one trip costs one OSRM call.
   */
  async routeDiscovery(body: RouteFairgroundsBodyDto): Promise<{
    route: { type: 'LineString'; coordinates: [number, number][] };
    distance_miles: number;
    duration_minutes: number;
    fairgrounds: FairgroundRouteCard[];
  }> {
    const route = await this.routePlanner.plan([body.from, ...(body.waypoints ?? []), body.to]);
    const routeJson = JSON.stringify(route.geometry);

    const qb = this.fairgrounds
      .createQueryBuilder('f')
      .where(VISIBLE)
      .andWhere('f.location IS NOT NULL')
      .andWhere('ST_DWithin(f.location, ST_GeomFromGeoJSON(:routeJson)::geography, :bufferMeters)')
      .addSelect('ST_Distance(f.location, ST_GeomFromGeoJSON(:routeJson)::geography)::int', 'detour_meters')
      .addSelect(
        'ST_LineLocatePoint(ST_GeomFromGeoJSON(:routeJson)::geometry, f.location::geometry)::float',
        'route_pos',
      )
      .addSelect('(SELECT COUNT(*) FROM fairground_arenas a WHERE a.fairground_id = f.id)::int', 'arena_count')
      .setParameters({ routeJson, bufferMeters: (body.buffer_miles ?? 50) * METERS_PER_MILE })
      .orderBy('route_pos', 'ASC')
      .addOrderBy('f.id', 'ASC');
    this.applyFilters(qb, { state: body.state, q: body.q });

    const { entities, raw } = await qb.getRawAndEntities<{
      detour_meters: number;
      route_pos: number;
      arena_count: number;
    }>();
    const cards = await this.toCards(entities, raw);

    return {
      route: route.geometry,
      distance_miles: Math.round((route.distanceMeters / METERS_PER_MILE) * 10) / 10,
      duration_minutes: Math.round(route.durationSeconds / 60),
      fairgrounds: cards.map((card, i) => ({
        ...card,
        detour_miles: Math.round((Number(raw[i].detour_meters) / METERS_PER_MILE) * 10) / 10,
        route_position: Number(raw[i].route_pos),
      })),
    };
  }

  /** List cards for `page`; `raw[i]` carries the `arena_count` for `page[i]`. */
  private async toCards(page: Fairground[], raw: Array<{ arena_count: number }>): Promise<FairgroundCard[]> {
    const ids = page.map((f) => f.id);

    const [photoRows, eventRows] = ids.length
      ? await Promise.all([
          this.photos.find({ where: { fairgroundId: In(ids) }, order: { sortOrder: 'ASC', createdAt: 'ASC' } }),
          this.events.find({
            where: { fairgroundId: In(ids), isActive: true, endsOn: MoreThanOrEqual(todayIso()) },
            order: { startsOn: 'ASC' },
          }),
        ])
      : [[], []];

    const photosBy = new Map<string, FairgroundPhoto[]>();
    for (const p of photoRows) {
      const list = photosBy.get(p.fairgroundId) ?? [];
      if (list.length < CARD_PHOTOS) list.push(p);
      photosBy.set(p.fairgroundId, list);
    }
    const nextEventBy = new Map<string, FairgroundEvent>();
    for (const e of eventRows) if (!nextEventBy.has(e.fairgroundId)) nextEventBy.set(e.fairgroundId, e);

    return page.map((f, i) => {
      const next = nextEventBy.get(f.id);
      return {
        id: f.id,
        slug: f.slug,
        name: f.name,
        city: f.city,
        state: f.state,
        stateName: stateName(f.state),
        location: f.location,
        isStateFair: f.isStateFair,
        arenaCount: Number(raw[i]?.arena_count ?? 0),
        nextEvent: next ? { name: next.name, startsOn: next.startsOn, endsOn: next.endsOn } : null,
        photos: (photosBy.get(f.id) ?? []).map(toPhoto),
      };
    });
  }

  async detail(slug: string): Promise<FairgroundDetail> {
    const f = await this.fairgrounds
      .createQueryBuilder('f')
      .where(VISIBLE)
      .andWhere('f.slug = :slug', { slug })
      .getOne();
    if (!f) throw new NotFoundException(`Fairground ${slug} not found`);
    const [photos, arenas, events] = await Promise.all([
      this.photos.find({ where: { fairgroundId: f.id }, order: { sortOrder: 'ASC', createdAt: 'ASC' } }),
      this.arenas.find({ where: { fairgroundId: f.id }, order: { sortOrder: 'ASC', name: 'ASC' } }),
      this.events.find({
        where: { fairgroundId: f.id, isActive: true, endsOn: MoreThanOrEqual(todayIso()) },
        order: { startsOn: 'ASC' },
      }),
    ]);
    return toDetail(f, photos, arenas, events);
  }
}
