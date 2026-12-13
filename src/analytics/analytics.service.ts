import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { UserEvent, UserEventType } from './entities/user-event.entity';

/** Radius for a nearby search that didn't send its own radiusKm. */
const NEARBY_DEFAULT_RADIUS_KM = 100;

export interface TrackEventInput {
  eventType: UserEventType;
  actorId?: string | null;
  sessionId?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  ownerId?: string | null;
  data?: Record<string, unknown> | null;
}

/**
 * First-party analytics event sink. `track()` is best-effort and must be
 * called fire-and-forget (`void this.analytics.track(...)`) — it never throws,
 * so a tracking hiccup can never break a traveler-facing request.
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @InjectRepository(UserEvent)
    private readonly events: Repository<UserEvent>,
  ) {}

  async track(input: TrackEventInput): Promise<void> {
    try {
      await this.events.insert({
        eventType: input.eventType,
        actorId: input.actorId ?? null,
        sessionId: input.sessionId ?? null,
        subjectType: input.subjectType ?? null,
        subjectId: input.subjectId ?? null,
        ownerId: input.ownerId ?? null,
        // Cast: TypeORM's QueryDeepPartialEntity can't absorb an index-signature
        // jsonb type like Record<string, unknown>.
        data: (input.data ?? null) as QueryDeepPartialEntity<UserEvent>['data'],
      });
    } catch (err) {
      this.logger.warn(
        `Failed to track ${input.eventType} event: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Stores a batch of app-sent events (first-party; never forwarded anywhere).
   * Best-effort like `track()`: bad rows are dropped, the call never throws.
   * Payloads are capped so a buggy client can't bloat the table, and phone
   * clocks are trusted only within the last day.
   */
  async trackClientBatch(
    actorId: string | null,
    events: {
      type: string;
      at?: string;
      sessionId?: string;
      deviceId?: string;
      subjectType?: string;
      subjectId?: string;
      data?: Record<string, unknown>;
    }[],
  ): Promise<number> {
    const now = Date.now();
    const rows = events.map((e) => {
      const at = e.at ? Date.parse(e.at) : NaN;
      const createdAt =
        Number.isFinite(at) && at <= now + 60_000 && at >= now - 86_400_000
          ? new Date(at)
          : new Date(now);
      let data: Record<string, unknown> = { ...(e.data ?? {}) };
      if (e.deviceId) data.deviceId = e.deviceId;
      if (JSON.stringify(data).length > 2000) {
        data = { truncated: true, deviceId: e.deviceId ?? null };
      }
      return {
        eventType: e.type as UserEventType,
        actorId,
        sessionId: e.sessionId ?? null,
        subjectType: e.subjectType ?? null,
        subjectId: e.subjectId ?? null,
        ownerId: null,
        data: data as QueryDeepPartialEntity<UserEvent>['data'],
        createdAt,
      };
    });
    if (rows.length === 0) return 0;
    try {
      await this.events.insert(rows);
      return rows.length;
    } catch (err) {
      this.logger.warn(
        `Failed to store ${rows.length} app events: ${(err as Error).message}`,
      );
      return 0;
    }
  }

  /**
   * Counts view events (listing_view + profile_view) for a host in
   * [from, to). Self-views (the host looking at their own listing) are
   * excluded so the dashboard reflects real traveler interest.
   */
  async countOwnerViews(
    ownerId: string,
    from: Date,
    to?: Date,
  ): Promise<number> {
    const qb = this.events
      .createQueryBuilder('e')
      .where('e.owner_id = :ownerId', { ownerId })
      .andWhere('e.event_type IN (:...types)', {
        types: [UserEventType.listing_view, UserEventType.profile_view],
      })
      .andWhere('e.created_at >= :from', { from })
      .andWhere('(e.actor_id IS NULL OR e.actor_id <> :ownerId)', { ownerId });
    if (to) qb.andWhere('e.created_at < :to', { to });
    return qb.getCount();
  }

  /**
   * Tallies amenity demand from `search_performed` events since `since` that
   * were "near" the host — the signal behind the dashboard's Opportunity Radar.
   * A search counts if ANY of its location filters points at the host:
   *   - its `state` matches one of `near.states` (case-insensitive), or
   *   - its `city` matches one of `near.cities` (case-insensitive), or
   *   - its lat/lng lies within the search's own `radiusKm` (default
   *     NEARBY_DEFAULT_RADIUS_KM) of one of `near.points`.
   * Map/"nearby" searches carry only lat/lng and city searches only a city, so
   * matching on state alone silently dropped most real searches.
   * Returns amenity keys with their search counts, most-searched first.
   *
   * The CASE guard keeps `jsonb_array_elements_text` from erroring on events
   * whose `data.amenities` is absent or (defensively) not an array.
   */
  async searchedAmenityCounts(
    near: {
      states: string[];
      cities: string[];
      points: { lat: number; lng: number }[];
    },
    since: Date,
  ): Promise<{ amenity: string; count: number }[]> {
    const { states, cities, points } = near;
    if (!states.length && !cities.length && !points.length) return [];
    const rows: { amenity: string; count: string | number }[] =
      await this.events.query(
        `SELECT elem AS amenity, COUNT(*)::int AS count
           FROM user_events e
           CROSS JOIN LATERAL jsonb_array_elements_text(
             CASE WHEN jsonb_typeof(e.data->'amenities') = 'array'
                  THEN e.data->'amenities' ELSE '[]'::jsonb END
           ) AS elem
          WHERE e.event_type = $1
            AND e.created_at >= $2
            AND (
              lower(e.data->>'state') = ANY($3)
              OR lower(e.data->>'city') = ANY($4)
              OR (
                jsonb_typeof(e.data->'latitude') = 'number'
                AND jsonb_typeof(e.data->'longitude') = 'number'
                AND EXISTS (
                  SELECT 1 FROM unnest($5::float8[], $6::float8[]) AS p(lat, lng)
                   WHERE 2 * 6371 * asin(sqrt(
                     power(sin(radians((e.data->>'latitude')::float8 - p.lat) / 2), 2) +
                     cos(radians(p.lat)) * cos(radians((e.data->>'latitude')::float8)) *
                     power(sin(radians((e.data->>'longitude')::float8 - p.lng) / 2), 2)
                   )) <= CASE WHEN jsonb_typeof(e.data->'radiusKm') = 'number'
                              THEN (e.data->>'radiusKm')::float8
                              ELSE $7 END
                )
              )
            )
          GROUP BY elem
          ORDER BY count DESC
          LIMIT 20`,
        [
          UserEventType.search_performed,
          since,
          states.map((s) => s.toLowerCase()),
          cities.map((c) => c.toLowerCase()),
          points.map((p) => p.lat),
          points.map((p) => p.lng),
          NEARBY_DEFAULT_RADIUS_KM,
        ],
      );
    return rows.map((r) => ({ amenity: r.amenity, count: Number(r.count) }));
  }
}
