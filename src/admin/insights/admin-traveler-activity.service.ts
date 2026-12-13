import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../audit/audit-log.service';
import type { InsightsWindowDays } from './admin-insights.service';

const n = (v: unknown): number => Number(v ?? 0);

/**
 * What a clickable number on Traveler insights stands for. Each metric is a
 * set of travelers (people) plus, where it makes sense, the matching events.
 */
export const PEOPLE_METRICS = [
  'searchers',
  'zero_result_searchers',
  'viewers',
  'messagers',
  'checkout_started',
  'checkout_unpaid',
  'checkout_paid',
  'booking_status',
  'signups',
  'active',
  'app_event',
] as const;
export type PeopleMetric = (typeof PEOPLE_METRICS)[number];

/** Search-payload facets a top-list row can drill into. */
const SEARCH_FACETS: Record<string, string> = {
  state: `UPPER(TRIM(e.data->>'state')) = UPPER($2)`,
  city: `INITCAP(TRIM(e.data->>'city')) = INITCAP($2)`,
  q: `LOWER(TRIM(e.data->>'q')) = LOWER($2)`,
  listingCategory: `e.data->'listingCategory' ? $2`,
  listingSubType: `e.data->'listingSubType' ? $2`,
  propertyType: `e.data->'propertyType' ? $2`,
  amenity: `e.data->'amenities' ? $2`,
  guests: `COALESCE(e.data->>'guests', 'not set') = $2`,
  horses: `COALESCE(e.data->>'horses', 'not set') = $2`,
};

export interface PersonRow {
  userId: string;
  name: string | null;
  email: string | null;
  count: number;
  lastAt: string;
}

export interface PeopleResult {
  metric: PeopleMetric;
  facet: string | null;
  value: string | null;
  /** Matching actions with no traveler attached (signed-out visitors). */
  anonymousCount: number;
  people: PersonRow[];
}

export interface TimelineItem {
  at: string;
  kind: string;
  label: string;
  detail: string | null;
  sessionId: string | null;
  link: {
    type: 'property' | 'park' | 'fairground' | 'booking' | 'conversation';
    id: string;
  } | null;
}

export interface TravelerTimeline {
  user: {
    id: string;
    name: string | null;
    email: string | null;
    joinedAt: string | null;
    lastActiveAt: string | null;
  };
  counts: Record<string, number>;
  items: TimelineItem[];
}

export interface BehaviorReport {
  window: { days: InsightsWindowDays; since: string | null };
  active: {
    signedInTravelers: number;
    devices: number;
    sessions: number;
    avgSessionMinutes: number | null;
    newTravelers: number;
    returningTravelers: number;
  };
  dailyActive: {
    day: string;
    travelers: number;
    devices: number;
    sessions: number;
  }[];
  topScreens: { key: string; count: number }[];
  topTaps: { key: string; count: number }[];
  topFilters: { key: string; count: number }[];
  checkout: { started: number; left: number; paid: number };
  checkoutLeft: {
    userId: string | null;
    name: string | null;
    email: string | null;
    propertyId: string | null;
    title: string | null;
    step: string | null;
    at: string;
  }[];
  retention: {
    cohortWeek: string;
    signedUp: number;
    /** Share of the cohort active in week 1, 2, 3, 4 after signing up. */
    weeks: (number | null)[];
  }[];
  funnel: { step: string; travelers: number }[];
}

/**
 * Per-traveler activity for the admin console: who is behind each number,
 * one traveler's full timeline, and the app behavior report. Read-only, and
 * built only from RideJoy's own database.
 */
@Injectable()
export class AdminTravelerActivityService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly audit: AuditLogService,
  ) {}

  async people(
    metric: PeopleMetric,
    days: InsightsWindowDays,
    facet: string | null,
    value: string | null,
  ): Promise<PeopleResult> {
    const since =
      days === null ? null : new Date(Date.now() - days * 86_400_000);
    const win = (col: string) => `($1::timestamptz IS NULL OR ${col} >= $1)`;
    const params: unknown[] = [since];
    let source: string; // SELECT actor_id AS uid, created_at AS at FROM ...
    let anonymousSql: string | null = null;

    const eventSource = (types: string[], extra = '') => {
      const where = `e.event_type IN (${types.map((t) => `'${t}'`).join(',')}) AND ${win('e.created_at')} ${extra}`;
      anonymousSql = `SELECT COUNT(*) AS c FROM user_events e WHERE ${where} AND e.actor_id IS NULL`;
      return `SELECT e.actor_id AS uid, e.created_at AS at FROM user_events e WHERE ${where}`;
    };

    switch (metric) {
      case 'searchers':
      case 'zero_result_searchers': {
        let extra =
          metric === 'zero_result_searchers'
            ? `AND (e.data->>'resultCount')::int = 0`
            : '';
        if (facet) {
          const cond = SEARCH_FACETS[facet];
          if (!cond || value === null) {
            throw new BadRequestException('Unknown search facet');
          }
          extra += ` AND ${cond}`;
          params.push(value);
        }
        source = eventSource(['search_performed'], extra);
        break;
      }
      case 'viewers': {
        let extra = '';
        if (value) {
          extra = 'AND e.subject_id = $2::uuid';
          params.push(value);
        }
        source = eventSource(['listing_view'], extra);
        break;
      }
      case 'app_event': {
        if (!value)
          throw new BadRequestException('value (event type) is required');
        params.push(value);
        let extra = '';
        // facet "key:value" narrows on one payload field, e.g. "target:home_bubble:rv".
        if (facet && facet.includes(':')) {
          const idx = facet.indexOf(':');
          const key = facet.slice(0, idx);
          const val = facet.slice(idx + 1);
          if (!/^[a-zA-Z]{1,30}$/.test(key)) {
            throw new BadRequestException('Bad facet');
          }
          extra = `AND e.data->>'${key}' = $3`;
          params.push(val);
        }
        anonymousSql = `SELECT COUNT(*) AS c FROM user_events e WHERE e.event_type = $2 AND ${win('e.created_at')} ${extra} AND e.actor_id IS NULL`;
        source = `SELECT e.actor_id AS uid, e.created_at AS at FROM user_events e WHERE e.event_type = $2 AND ${win('e.created_at')} ${extra}`;
        break;
      }
      case 'active':
        source = `SELECT e.actor_id AS uid, e.created_at AS at FROM user_events e WHERE ${win('e.created_at')}`;
        anonymousSql = null;
        break;
      case 'messagers':
        source = `SELECT m.sender_id AS uid, m.created_at AS at FROM messages m
                  WHERE m.deleted_at IS NULL AND m.sender_side = 'traveler' AND ${win('m.created_at')}`;
        break;
      case 'checkout_started':
      case 'checkout_unpaid':
      case 'checkout_paid': {
        const st =
          metric === 'checkout_paid'
            ? `AND g.status = 'paid'`
            : metric === 'checkout_unpaid'
              ? `AND g.status <> 'paid'`
              : '';
        source = `SELECT g.traveler_id AS uid, g.created_at AS at FROM booking_groups g WHERE ${win('g.created_at')} ${st}`;
        break;
      }
      case 'booking_status':
        if (!value) throw new BadRequestException('value (status) is required');
        params.push(value);
        source = `SELECT b.traveler_id AS uid, b.created_at AS at FROM bookings b WHERE ${win('b.created_at')} AND b.status::text = $2`;
        break;
      case 'signups':
        source = `SELECT u.id AS uid, u.created_at AS at FROM users u WHERE ${win('u.created_at')}`;
        break;
      default:
        throw new BadRequestException('Unknown metric');
    }

    const rows = await this.db.query<
      {
        uid: string;
        name: string | null;
        email: string | null;
        count: string;
        last_at: Date;
      }[]
    >(
      `SELECT s.uid, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS name,
              u.email, COUNT(*) AS count, MAX(s.at) AS last_at
       FROM (${source}) s
       LEFT JOIN users u ON u.id = s.uid
       WHERE s.uid IS NOT NULL
       GROUP BY s.uid, u.first_name, u.last_name, u.email
       ORDER BY last_at DESC
       LIMIT 500`,
      params,
    );
    let anonymousCount = 0;
    if (anonymousSql) {
      const a = await this.db.query<{ c: string }[]>(anonymousSql, params);
      anonymousCount = n(a[0]?.c);
    }
    return {
      metric,
      facet,
      value,
      anonymousCount,
      people: rows.map((r) => ({
        userId: r.uid,
        name: r.name,
        email: r.email,
        count: n(r.count),
        lastAt: new Date(r.last_at).toISOString(),
      })),
    };
  }

  async timeline(
    userId: string,
    adminUserId: string,
    ipAddress: string | null,
    limit = 300,
  ): Promise<TravelerTimeline> {
    const users = await this.db.query<
      {
        id: string;
        name: string | null;
        email: string | null;
        created_at: Date;
      }[]
    >(
      `SELECT id, NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), '') AS name, email, created_at
       FROM users WHERE id = $1`,
      [userId],
    );
    const u = users[0];
    if (!u) throw new BadRequestException('Traveler not found');

    const [events, messages, groups, bookings, favorites] = await Promise.all([
      this.db.query<
        {
          created_at: Date;
          event_type: string;
          session_id: string | null;
          subject_type: string | null;
          subject_id: string | null;
          data: Record<string, unknown> | null;
          property_title: string | null;
          park_name: string | null;
          fairground_name: string | null;
        }[]
      >(
        `SELECT e.created_at, e.event_type, e.session_id, e.subject_type, e.subject_id, e.data,
                pr.title AS property_title, pk.full_name AS park_name, fg.name AS fairground_name
         FROM user_events e
         LEFT JOIN properties pr ON pr.id = e.subject_id AND e.subject_type IN ('property', 'listing')
         LEFT JOIN parks pk ON pk.id = e.subject_id AND e.subject_type = 'park'
         LEFT JOIN fairgrounds fg ON fg.id = e.subject_id AND e.subject_type = 'fairground'
         WHERE e.actor_id = $1
         ORDER BY e.created_at DESC LIMIT $2`,
        [userId, limit],
      ),
      this.db.query<
        {
          created_at: Date;
          conversation_id: string;
          title: string | null;
          first: boolean;
        }[]
      >(
        `SELECT m.created_at, m.conversation_id, pr.title,
                m.created_at = MIN(m.created_at) OVER (PARTITION BY m.conversation_id) AS first
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         LEFT JOIN properties pr ON pr.id = c.property_id
         WHERE m.sender_id = $1 AND m.deleted_at IS NULL
         ORDER BY m.created_at DESC LIMIT $2`,
        [userId, limit],
      ),
      this.db.query<
        {
          id: string;
          created_at: Date;
          status: string;
          total_cents: string | null;
        }[]
      >(
        `SELECT id, created_at, status::text AS status, total_cents
         FROM booking_groups WHERE traveler_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [userId],
      ),
      this.db.query<
        { id: string; created_at: Date; status: string; title: string | null }[]
      >(
        `SELECT b.id, b.created_at, b.status::text AS status, pr.title
         FROM bookings b LEFT JOIN properties pr ON pr.id = b.property_id
         WHERE b.traveler_id = $1 ORDER BY b.created_at DESC LIMIT 100`,
        [userId],
      ),
      this.db.query<
        { created_at: Date; property_id: string; title: string | null }[]
      >(
        `SELECT f.created_at, f.property_id, pr.title
         FROM traveler_favorites f LEFT JOIN properties pr ON pr.id = f.property_id
         WHERE f.user_id = $1 ORDER BY f.created_at DESC LIMIT 100`,
        [userId],
      ),
    ]);

    const items: TimelineItem[] = [];
    const iso = (d: Date) => new Date(d).toISOString();
    for (const e of events) items.push(describeEvent(e));
    for (const m of messages) {
      items.push({
        at: iso(m.created_at),
        kind: m.first ? 'conversation_started' : 'message_sent',
        label: m.first ? 'Started a conversation' : 'Sent a message',
        detail: m.title,
        sessionId: null,
        link: { type: 'conversation', id: m.conversation_id },
      });
    }
    for (const g of groups) {
      const total = g.total_cents
        ? `$${(n(g.total_cents) / 100).toFixed(2)}`
        : null;
      items.push({
        at: iso(g.created_at),
        kind: 'checkout',
        label:
          g.status === 'paid'
            ? 'Checked out and paid'
            : `Checkout (${g.status})`,
        detail: total,
        sessionId: null,
        link: null,
      });
    }
    for (const b of bookings) {
      items.push({
        at: iso(b.created_at),
        kind: 'booking',
        label: `Booking ${b.status.replace(/_/g, ' ')}`,
        detail: b.title,
        sessionId: null,
        link: { type: 'booking', id: b.id },
      });
    }
    for (const f of favorites) {
      items.push({
        at: iso(f.created_at),
        kind: 'favorite',
        label: 'Saved to favorites',
        detail: f.title,
        sessionId: null,
        link: { type: 'property', id: f.property_id },
      });
    }
    items.push({
      at: iso(u.created_at),
      kind: 'signup',
      label: 'Joined RideJoy',
      detail: null,
      sessionId: null,
      link: null,
    });
    items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

    await this.audit.write({
      adminUserId,
      action: 'admin.traveler_timeline.view',
      targetType: 'user',
      targetId: userId,
      payload: { limit },
      ipAddress: ipAddress ?? undefined,
    });

    const counts: Record<string, number> = {};
    for (const it of items) counts[it.kind] = (counts[it.kind] ?? 0) + 1;

    return {
      user: {
        id: u.id,
        name: u.name,
        email: u.email,
        joinedAt: iso(u.created_at),
        lastActiveAt: items.find((i) => i.kind !== 'signup')?.at ?? null,
      },
      counts,
      items: items.slice(0, limit),
    };
  }

  async behavior(days: InsightsWindowDays): Promise<BehaviorReport> {
    const since =
      days === null ? null : new Date(Date.now() - days * 86_400_000);
    const p = [since];
    const win = `($1::timestamptz IS NULL OR created_at >= $1)`;

    const [
      active,
      sessionLen,
      newVsReturning,
      daily,
      topScreens,
      topTaps,
      topFilters,
      checkout,
      checkoutLeft,
      retention,
      funnel,
    ] = await Promise.all([
      this.db.query<Record<string, string>[]>(
        `SELECT COUNT(DISTINCT actor_id) AS travelers,
                COUNT(DISTINCT data->>'deviceId') AS devices,
                COUNT(DISTINCT session_id) AS sessions
         FROM user_events WHERE ${win}`,
        p,
      ),
      this.db.query<{ avg_min: string | null }[]>(
        `SELECT AVG(EXTRACT(EPOCH FROM (last_at - first_at)) / 60) AS avg_min
         FROM (SELECT session_id, MIN(created_at) AS first_at, MAX(created_at) AS last_at
               FROM user_events WHERE session_id IS NOT NULL AND ${win}
               GROUP BY session_id HAVING COUNT(*) > 1) s`,
        p,
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT COUNT(*) FILTER (WHERE u.created_at >= COALESCE($1::timestamptz, '-infinity')) AS new_travelers,
                COUNT(*) FILTER (WHERE u.created_at < COALESCE($1::timestamptz, '-infinity')) AS returning_travelers
         FROM (SELECT DISTINCT actor_id FROM user_events WHERE actor_id IS NOT NULL AND ${win}) a
         JOIN users u ON u.id = a.actor_id`,
        p,
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT to_char((created_at AT TIME ZONE 'America/New_York')::date, 'YYYY-MM-DD') AS day,
                COUNT(DISTINCT actor_id) AS travelers,
                COUNT(DISTINCT data->>'deviceId') AS devices,
                COUNT(DISTINCT session_id) AS sessions
         FROM user_events WHERE ${win} GROUP BY 1 ORDER BY 1`,
        p,
      ),
      this.topKeys(
        `data->>'screen'`,
        `event_type = 'screen_view' AND ${win}`,
        p,
      ),
      this.topKeys(`data->>'target'`, `event_type = 'tap' AND ${win}`, p),
      this.db.query<{ key: string; count: string }[]>(
        `SELECT k AS key, COUNT(*) AS count
         FROM user_events, jsonb_object_keys(
           CASE WHEN jsonb_typeof(data->'filters') = 'object' THEN data->'filters' ELSE '{}'::jsonb END) AS k
         WHERE event_type = 'filters_applied' AND ${win}
         GROUP BY 1 ORDER BY count DESC LIMIT 20`,
        p,
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT
           (SELECT COUNT(*) FROM user_events WHERE event_type = 'checkout_started' AND ${win}) AS started,
           (SELECT COUNT(*) FROM user_events WHERE event_type = 'checkout_left' AND ${win}) AS left_count,
           (SELECT COUNT(*) FROM booking_groups WHERE status = 'paid' AND ${win}) AS paid`,
        p,
      ),
      this.db.query<
        {
          actor_id: string | null;
          name: string | null;
          email: string | null;
          subject_id: string | null;
          title: string | null;
          step: string | null;
          created_at: Date;
        }[]
      >(
        `SELECT e.actor_id, NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS name,
                u.email, e.subject_id, pr.title, e.data->>'step' AS step, e.created_at
         FROM user_events e
         LEFT JOIN users u ON u.id = e.actor_id
         LEFT JOIN properties pr ON pr.id = e.subject_id
         WHERE e.event_type = 'checkout_left' AND ($1::timestamptz IS NULL OR e.created_at >= $1)
         ORDER BY e.created_at DESC LIMIT 50`,
        p,
      ),
      this.db.query<
        {
          cohort: string;
          signed_up: string;
          w1: string;
          w2: string;
          w3: string;
          w4: string;
          age_weeks: string;
        }[]
      >(
        `WITH cohorts AS (
           SELECT id, date_trunc('week', created_at) AS cohort FROM users
           WHERE created_at >= now() - interval '12 weeks'
         ), act AS (
           SELECT DISTINCT e.actor_id, date_trunc('week', e.created_at) AS wk
           FROM user_events e WHERE e.actor_id IS NOT NULL
             AND e.created_at >= now() - interval '17 weeks'
         )
         SELECT to_char(c.cohort, 'YYYY-MM-DD') AS cohort, COUNT(*) AS signed_up,
           COUNT(DISTINCT CASE WHEN a.wk = c.cohort + interval '1 week' THEN c.id END) AS w1,
           COUNT(DISTINCT CASE WHEN a.wk = c.cohort + interval '2 weeks' THEN c.id END) AS w2,
           COUNT(DISTINCT CASE WHEN a.wk = c.cohort + interval '3 weeks' THEN c.id END) AS w3,
           COUNT(DISTINCT CASE WHEN a.wk = c.cohort + interval '4 weeks' THEN c.id END) AS w4,
           FLOOR(EXTRACT(EPOCH FROM (date_trunc('week', now()) - c.cohort)) / 604800) AS age_weeks
         FROM cohorts c LEFT JOIN act a ON a.actor_id = c.id
         GROUP BY c.cohort ORDER BY c.cohort DESC`,
        [],
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT
           (SELECT COUNT(DISTINCT actor_id) FROM user_events WHERE event_type = 'search_performed' AND ${win}) AS searched,
           (SELECT COUNT(DISTINCT actor_id) FROM user_events WHERE event_type = 'listing_view' AND ${win}) AS viewed,
           (SELECT COUNT(DISTINCT sender_id) FROM messages WHERE sender_side = 'traveler' AND deleted_at IS NULL AND ${win}) AS messaged,
           (SELECT COUNT(DISTINCT traveler_id) FROM booking_groups WHERE ${win}) AS checkout,
           (SELECT COUNT(DISTINCT traveler_id) FROM booking_groups WHERE status = 'paid' AND ${win}) AS booked`,
        p,
      ),
    ]);

    // The retention query counts per joined row; recount signed_up per cohort.
    const cohortSizes = await this.db.query<{ cohort: string; c: string }[]>(
      `SELECT to_char(date_trunc('week', created_at), 'YYYY-MM-DD') AS cohort, COUNT(*) AS c
       FROM users WHERE created_at >= now() - interval '12 weeks' GROUP BY 1`,
    );
    const size = new Map(cohortSizes.map((r) => [r.cohort, n(r.c)]));

    const a = active[0] ?? {};
    const nr = newVsReturning[0] ?? {};
    const c = checkout[0] ?? {};
    const f = funnel[0] ?? {};
    const avg = sessionLen[0]?.avg_min;
    return {
      window: { days, since: since ? since.toISOString() : null },
      active: {
        signedInTravelers: n(a.travelers),
        devices: n(a.devices),
        sessions: n(a.sessions),
        avgSessionMinutes:
          avg == null ? null : Math.round(Number(avg) * 10) / 10,
        newTravelers: n(nr.new_travelers),
        returningTravelers: n(nr.returning_travelers),
      },
      dailyActive: daily.map((r) => ({
        day: r.day,
        travelers: n(r.travelers),
        devices: n(r.devices),
        sessions: n(r.sessions),
      })),
      topScreens,
      topTaps,
      topFilters: topFilters.map((r) => ({ key: r.key, count: n(r.count) })),
      checkout: {
        started: n(c.started),
        left: n(c.left_count),
        paid: n(c.paid),
      },
      checkoutLeft: checkoutLeft.map((r) => ({
        userId: r.actor_id,
        name: r.name,
        email: r.email,
        propertyId: r.subject_id,
        title: r.title,
        step: r.step,
        at: new Date(r.created_at).toISOString(),
      })),
      retention: retention.map((r) => {
        const signedUp = size.get(r.cohort) ?? n(r.signed_up);
        const age = n(r.age_weeks);
        const pct = (v: string, week: number) =>
          week > age || signedUp === 0
            ? null
            : Math.round((n(v) / signedUp) * 100);
        return {
          cohortWeek: r.cohort,
          signedUp,
          weeks: [pct(r.w1, 1), pct(r.w2, 2), pct(r.w3, 3), pct(r.w4, 4)],
        };
      }),
      funnel: [
        { step: 'Searched', travelers: n(f.searched) },
        { step: 'Viewed a listing', travelers: n(f.viewed) },
        { step: 'Messaged a host', travelers: n(f.messaged) },
        { step: 'Started checkout', travelers: n(f.checkout) },
        { step: 'Booked and paid', travelers: n(f.booked) },
      ],
    };
  }

  private async topKeys(
    expr: string,
    where: string,
    params: unknown[],
  ): Promise<{ key: string; count: number }[]> {
    const rows = await this.db.query<{ key: string; count: string }[]>(
      `SELECT ${expr} AS key, COUNT(*) AS count FROM user_events
       WHERE ${where} AND NULLIF(${expr}, '') IS NOT NULL
       GROUP BY 1 ORDER BY count DESC LIMIT 20`,
      params,
    );
    return rows.map((r) => ({ key: r.key, count: n(r.count) }));
  }
}

const PLACE_LABELS: Record<string, string> = {
  guest_listing: 'guest stay',
  horse_accommodation: 'horse stay',
  combined: 'guest + horse',
  day_experience: 'day experience',
  all_inclusive: 'overnight experience',
  entire_house: 'house',
  private_cabin: 'cabin',
  rv_trailer: 'RV hookup',
  dry_camping: 'camping',
  horse_layover: 'horse layover',
  single_day_experience: 'day ride',
  multi_day_experience: 'multi-day ride',
};

const placeList = (v: unknown): string | false =>
  Array.isArray(v) &&
  v.length > 0 &&
  (v as unknown[]).map((x) => PLACE_LABELS[String(x)] ?? String(x)).join('/');

/** "TravelerListingDetail" → "listing detail". */
function screenName(raw: string): string {
  return (
    raw
      .replace(/Screen$/, '')
      .replace(/^Traveler/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .trim() || raw
  );
}

function describeEvent(e: {
  created_at: Date;
  event_type: string;
  session_id: string | null;
  subject_type: string | null;
  subject_id: string | null;
  data: Record<string, unknown> | null;
  property_title: string | null;
  park_name: string | null;
  fairground_name: string | null;
}): TimelineItem {
  const d = e.data ?? {};
  const scalar = (v: unknown): string | null =>
    typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
      ? String(v)
      : null;
  const str = (v: unknown) =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  const base = {
    at: new Date(e.created_at).toISOString(),
    kind: e.event_type,
    sessionId: e.session_id,
  };
  const property = e.subject_id
    ? ({ type: 'property', id: e.subject_id } as const)
    : null;
  switch (e.event_type) {
    case 'search_performed': {
      const parts = [
        str(d.q) && `"${str(d.q)}"`,
        str(d.state),
        str(d.city),
        placeList(d.listingCategory),
        placeList(d.listingSubType),
        scalar(d.horses) != null && `${scalar(d.horses)} horses`,
        scalar(d.guests) != null && `${scalar(d.guests)} guests`,
        scalar(d.checkIn) != null && `from ${scalar(d.checkIn)}`,
        d.latitude != null && 'nearby',
      ].filter(Boolean);
      return {
        ...base,
        label:
          d.resultCount === 0
            ? 'Searched (no results)'
            : `Searched (${scalar(d.resultCount) ?? '?'} results)`,
        detail: parts.join(' · ') || 'all listings',
        link: null,
      };
    }
    case 'listing_view':
      return {
        ...base,
        label: 'Viewed a listing',
        detail: e.property_title,
        link: property,
      };
    case 'memory_view':
      return { ...base, label: 'Watched a memory', detail: null, link: null };
    case 'app_open':
      return {
        ...base,
        label: 'Opened the app',
        detail: str(d.appVersion),
        link: null,
      };
    case 'app_background': {
      const secs = typeof d.durationSec === 'number' ? d.durationSec : null;
      return {
        ...base,
        label: 'Left the app',
        detail:
          secs != null
            ? `after ${Math.max(1, Math.round(secs / 60))} min`
            : null,
        link: null,
      };
    }
    case 'page_view':
      return {
        ...base,
        label: `Visited ${str(d.path) ?? 'a page'} on the website`,
        detail: d.entry === true ? (str(d.source) ?? 'direct') : null,
        link: null,
      };
    case 'book_click':
      return {
        ...base,
        label: 'Clicked Book on the website',
        detail: e.property_title,
        link: property,
      };
    case 'signup_started':
      return {
        ...base,
        label: 'Started signing up (website)',
        detail: null,
        link: null,
      };
    case 'signup_completed':
      return {
        ...base,
        label: 'Signed up on the website',
        detail: null,
        link: null,
      };
    case 'checkout_paid':
      return {
        ...base,
        label: 'Paid on the website',
        detail: e.property_title,
        link: property,
      };
    case 'screen_view': {
      const screen = str(d.screen);
      return {
        ...base,
        label: `Opened ${screen ? screenName(screen) : 'a screen'}`,
        detail: null,
        link: null,
      };
    }
    case 'tap':
      return {
        ...base,
        label: `Tapped ${str(d.label) ?? str(d.target) ?? 'something'}`,
        detail: str(d.screen),
        link: null,
      };
    case 'filters_applied': {
      const f =
        d.filters && typeof d.filters === 'object'
          ? Object.keys(d.filters)
          : [];
      return {
        ...base,
        label: 'Applied filters',
        detail: f.join(', ') || null,
        link: null,
      };
    }
    case 'map_opened':
      return {
        ...base,
        label: 'Opened the map',
        detail: str(d.from),
        link: null,
      };
    case 'park_view':
      return {
        ...base,
        label: 'Viewed a park',
        detail: e.park_name ?? str(d.name),
        link: e.subject_id ? { type: 'park', id: e.subject_id } : null,
      };
    case 'fairground_view':
      return {
        ...base,
        label: 'Viewed a fairground',
        detail: e.fairground_name ?? str(d.name),
        link: e.subject_id ? { type: 'fairground', id: e.subject_id } : null,
      };
    case 'route_planned':
      return {
        ...base,
        label: 'Planned a route',
        detail: [str(d.from), str(d.to)].filter(Boolean).join(' → ') || null,
        link: null,
      };
    case 'favorite_added':
      return {
        ...base,
        label: 'Saved to favorites',
        detail: e.property_title,
        link: property,
      };
    case 'favorite_removed':
      return {
        ...base,
        label: 'Removed a favorite',
        detail: e.property_title,
        link: property,
      };
    case 'checkout_started':
      return {
        ...base,
        label: 'Started checkout',
        detail: e.property_title,
        link: property,
      };
    case 'checkout_left':
      return {
        ...base,
        label: 'Left checkout without paying',
        detail:
          [e.property_title, str(d.step) && `at ${str(d.step)}`]
            .filter(Boolean)
            .join(' · ') || null,
        link: property,
      };
    case 'share':
      return {
        ...base,
        label: 'Shared',
        detail: e.property_title ?? str(d.what),
        link: property,
      };
    default:
      return {
        ...base,
        label: e.event_type.replace(/_/g, ' '),
        detail: null,
        link: null,
      };
  }
}
