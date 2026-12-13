import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/** How far back an insights report looks. `null` = everything ever logged. */
export type InsightsWindowDays = 7 | 30 | 90 | null;

export interface CountRow {
  key: string;
  count: number;
}

export interface TravelerInsights {
  window: { days: InsightsWindowDays; since: string | null };
  totals: {
    searches: number;
    /** Distinct signed-in travelers who searched. */
    signedInSearchers: number;
    /** Searches made while signed out — no traveler attached. */
    anonymousSearches: number;
    /** Searches that came back with nothing. */
    zeroResultSearches: number;
    listingViews: number;
    /** Distinct signed-in travelers who opened a listing. */
    signedInViewers: number;
  };
  daily: { day: string; searches: number; listingViews: number }[];
  topStates: CountRow[];
  topCities: CountRow[];
  topSearchTerms: CountRow[];
  stayTypes: CountRow[];
  listingTypes: CountRow[];
  guests: CountRow[];
  horses: CountRow[];
  usedNearby: number;
  usedDates: number;
  topAmenities: CountRow[];
  zeroResultSamples: {
    at: string;
    signedIn: boolean;
    filters: Record<string, unknown>;
  }[];
  topViewedListings: {
    propertyId: string;
    title: string | null;
    city: string | null;
    state: string | null;
    views: number;
    signedInViewers: number;
  }[];
  funnel: {
    checkoutsStarted: number;
    checkoutsPaid: number;
    checkoutsNotPaid: number;
    bookingsByStatus: CountRow[];
    conversationsStarted: number;
    messagesSent: number;
  };
}

const n = (v: unknown): number => Number(v ?? 0);

export interface DropoffStep {
  key: string;
  label: string;
  /** Distinct visitors (signed-in traveler, else the anonymous browser/install id). */
  visitors: number;
}

export interface DropoffReport {
  window: { days: InsightsWindowDays; since: string | null };
  web: DropoffStep[];
  app: DropoffStep[];
  /** New accounts made from each, in the window. */
  signups: { web: number; app: number };
  /** Where website visitors came from (utm_source, else the referring site). */
  webSources: CountRow[];
  /** First page of each website visit. */
  webLandingPages: CountRow[];
  /** Most-visited website pages, by distinct visitors. */
  webTopPages: CountRow[];
}

/** Who a row belongs to: the traveler, else the anonymous browser/install id. */
const VISITOR = `COALESCE(actor_id::text, data->>'deviceId')`;
const IS_WEB = `data->>'platform' = 'web'`;

/**
 * Read-only traveler-behaviour report for the admin console, built from the
 * `user_events` stream the traveler app already writes (search_performed,
 * listing_view) plus booking and messaging tables. Every query is a SELECT;
 * nothing here writes.
 *
 * Signed-out browsing is logged without an actor, so "searchers" counts
 * signed-in travelers only and signed-out searches are reported separately.
 */
@Injectable()
export class AdminInsightsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async travelers(days: InsightsWindowDays): Promise<TravelerInsights> {
    const since =
      days === null ? null : new Date(Date.now() - days * 86_400_000);
    // `$1` is the window start; a NULL start means "all time".
    const p = [since];
    const inWindow = '($1::timestamptz IS NULL OR created_at >= $1)';
    const searches = `event_type = 'search_performed' AND ${inWindow}`;

    const [
      totals,
      daily,
      topStates,
      topCities,
      topSearchTerms,
      stayTypes,
      listingTypes,
      guests,
      horses,
      filterUse,
      topAmenities,
      zeroResultSamples,
      topViewedListings,
      groups,
      bookingsByStatus,
      messaging,
    ] = await Promise.all([
      this.db.query<Record<string, string>[]>(
        `SELECT
           COUNT(*) FILTER (WHERE event_type = 'search_performed') AS searches,
           COUNT(DISTINCT actor_id) FILTER (WHERE event_type = 'search_performed') AS signed_in_searchers,
           COUNT(*) FILTER (WHERE event_type = 'search_performed' AND actor_id IS NULL) AS anonymous_searches,
           COUNT(*) FILTER (WHERE event_type = 'search_performed'
                              AND (data->>'resultCount')::int = 0) AS zero_result_searches,
           COUNT(*) FILTER (WHERE event_type = 'listing_view') AS listing_views,
           COUNT(DISTINCT actor_id) FILTER (WHERE event_type = 'listing_view') AS signed_in_viewers
         FROM user_events WHERE ${inWindow}`,
        p,
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT to_char((created_at AT TIME ZONE 'America/New_York')::date, 'YYYY-MM-DD') AS day,
                COUNT(*) FILTER (WHERE event_type = 'search_performed') AS searches,
                COUNT(*) FILTER (WHERE event_type = 'listing_view') AS listing_views
         FROM user_events
         WHERE event_type IN ('search_performed', 'listing_view') AND ${inWindow}
         GROUP BY 1 ORDER BY 1`,
        p,
      ),
      this.countBy(`UPPER(TRIM(data->>'state'))`, searches, p),
      this.countBy(`INITCAP(TRIM(data->>'city'))`, searches, p),
      this.countBy(`LOWER(TRIM(data->>'q'))`, searches, p),
      this.countByArray('listingCategory', searches, p),
      // What the app sends for "Listing type" (RV hookup, camping, cabin…).
      this.countByArray('listingSubType', searches, p),
      this.countBy(`COALESCE(data->>'guests', 'not set')`, searches, p, true),
      this.countBy(`COALESCE(data->>'horses', 'not set')`, searches, p, true),
      this.db.query<Record<string, string>[]>(
        `SELECT COUNT(*) FILTER (WHERE data ? 'latitude') AS nearby,
                COUNT(*) FILTER (WHERE data ? 'checkIn') AS dates
         FROM user_events WHERE ${searches}`,
        p,
      ),
      this.countByArray('amenities', searches, p),
      this.db.query<
        {
          created_at: Date;
          actor_id: string | null;
          data: Record<string, unknown>;
        }[]
      >(
        `SELECT created_at, actor_id, data FROM user_events
         WHERE ${searches} AND (data->>'resultCount')::int = 0
         ORDER BY created_at DESC LIMIT 25`,
        p,
      ),
      this.db.query<Record<string, string | null>[]>(
        `SELECT e.subject_id AS property_id, pr.title, pr.city, pr.state,
                COUNT(*) AS views, COUNT(DISTINCT e.actor_id) AS signed_in_viewers
         FROM user_events e
         LEFT JOIN properties pr ON pr.id = e.subject_id
         WHERE e.event_type = 'listing_view'
           AND ($1::timestamptz IS NULL OR e.created_at >= $1)
         GROUP BY e.subject_id, pr.title, pr.city, pr.state
         ORDER BY views DESC LIMIT 15`,
        p,
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT COUNT(*) AS started,
                COUNT(*) FILTER (WHERE status = 'paid') AS paid
         FROM booking_groups WHERE ${inWindow}`,
        p,
      ),
      this.countBy(`status::text`, inWindow, p, true, 'bookings'),
      this.db.query<Record<string, string>[]>(
        `SELECT
           (SELECT COUNT(*) FROM conversations WHERE ${inWindow}) AS conversations,
           (SELECT COUNT(*) FROM messages WHERE deleted_at IS NULL AND ${inWindow}) AS messages`,
        p,
      ),
    ]);

    const t = totals[0] ?? {};
    const g = groups[0] ?? {};
    const m = messaging[0] ?? {};
    return {
      window: { days, since: since ? since.toISOString() : null },
      totals: {
        searches: n(t.searches),
        signedInSearchers: n(t.signed_in_searchers),
        anonymousSearches: n(t.anonymous_searches),
        zeroResultSearches: n(t.zero_result_searches),
        listingViews: n(t.listing_views),
        signedInViewers: n(t.signed_in_viewers),
      },
      daily: daily.map((r) => ({
        day: r.day,
        searches: n(r.searches),
        listingViews: n(r.listing_views),
      })),
      topStates,
      topCities,
      topSearchTerms,
      stayTypes,
      listingTypes,
      guests,
      horses,
      usedNearby: n(filterUse[0]?.nearby),
      usedDates: n(filterUse[0]?.dates),
      topAmenities,
      zeroResultSamples: zeroResultSamples.map((r) => {
        const filters = { ...(r.data ?? {}) };
        delete filters.resultCount;
        return {
          at: new Date(r.created_at).toISOString(),
          signedIn: r.actor_id !== null,
          filters,
        };
      }),
      topViewedListings: topViewedListings.map((r) => ({
        propertyId: String(r.property_id),
        title: r.title,
        city: r.city,
        state: r.state,
        views: n(r.views),
        signedInViewers: n(r.signed_in_viewers),
      })),
      funnel: {
        checkoutsStarted: n(g.started),
        checkoutsPaid: n(g.paid),
        checkoutsNotPaid: n(g.started) - n(g.paid),
        bookingsByStatus,
        conversationsStarted: n(m.conversations),
        messagesSent: n(m.messages),
      },
    };
  }

  /**
   * Step-by-step funnel for the website and the app side by side, in distinct
   * visitors, so the biggest leak shows at a glance. The website sends its own
   * events (page_view, book_click, signup_*, checkout_paid) tagged platform=web;
   * everything else in the client stream comes from the app.
   */
  async dropoff(days: InsightsWindowDays): Promise<DropoffReport> {
    const since =
      days === null ? null : new Date(Date.now() - days * 86_400_000);
    const p = [since];
    const inWindow = '($1::timestamptz IS NULL OR created_at >= $1)';
    const web = `${IS_WEB} AND ${inWindow}`;
    const app = `(data->>'platform' IS DISTINCT FROM 'web') AND ${inWindow}`;
    const screenIs = (names: string[]) =>
      `event_type = 'screen_view' AND data->>'screen' IN (${names
        .map((x) => `'${x}'`)
        .join(', ')})`;
    const count = (where: string) =>
      `COUNT(DISTINCT ${VISITOR}) FILTER (WHERE ${where})`;

    const [webRow, appRow, sources, landing, topPages] = await Promise.all([
      this.db.query<Record<string, string>[]>(
        `SELECT
           ${count(`event_type = 'page_view'`)} AS visited,
           ${count(`event_type = 'page_view' AND data->>'path' LIKE '/listing/%'`)} AS viewed_stay,
           ${count(`event_type = 'book_click'`)} AS tapped_book,
           ${count(`event_type = 'page_view' AND data->>'path' LIKE '/book/%'`)} AS checkout,
           ${count(`event_type = 'checkout_paid'`)} AS paid,
           ${count(`event_type = 'signup_completed'`)} AS signups
         FROM user_events WHERE ${web}`,
        p,
      ),
      this.db.query<Record<string, string>[]>(
        `SELECT
           ${count(`event_type = 'app_open'`)} AS visited,
           ${count(screenIs(['TravelerListingDetail']))} AS viewed_stay,
           ${count(screenIs(['TravelerBooking']))} AS tapped_book,
           ${count(`event_type = 'checkout_started'`)} AS checkout,
           ${count(screenIs(['TravelerBookingRequestSent', 'TravelerBookingConfirmed']))} AS paid,
           ${count(screenIs(['ChooseAccountType']))} AS signups
         FROM user_events WHERE ${app}`,
        p,
      ),
      this.countBy(
        `COALESCE(NULLIF(data->>'source', ''), 'direct')`,
        `event_type = 'page_view' AND (data->>'entry')::boolean IS TRUE AND ${web}`,
        p,
        true,
      ),
      this.countBy(
        `data->>'path'`,
        `event_type = 'page_view' AND (data->>'entry')::boolean IS TRUE AND ${web}`,
        p,
      ),
      this.db.query<{ key: string; count: string }[]>(
        `SELECT data->>'path' AS key, COUNT(DISTINCT ${VISITOR}) AS count
         FROM user_events WHERE event_type = 'page_view' AND ${web}
         GROUP BY 1 ORDER BY count DESC, key LIMIT 15`,
        p,
      ),
    ]);

    const steps = (
      r: Record<string, string> | undefined,
      labels: [string, string, string, string, string],
    ): DropoffStep[] =>
      (
        ['visited', 'viewed_stay', 'tapped_book', 'checkout', 'paid'] as const
      ).map((key, i) => ({ key, label: labels[i], visitors: n(r?.[key]) }));

    return {
      window: { days, since: since ? since.toISOString() : null },
      web: steps(webRow[0], [
        'Visited the website',
        'Looked at a stay',
        'Clicked Book',
        'Reached checkout',
        'Paid',
      ]),
      app: steps(appRow[0], [
        'Opened the app',
        'Looked at a stay',
        'Opened the booking form',
        'Opened payment',
        'Booked',
      ]),
      signups: { web: n(webRow[0]?.signups), app: n(appRow[0]?.signups) },
      webSources: sources,
      webLandingPages: landing,
      webTopPages: topPages.map((r) => ({
        key: String(r.key),
        count: n(r.count),
      })),
    };
  }

  /** Top values of one scalar expression. `keepEmpty` keeps 'not set'-style buckets. */
  private async countBy(
    expr: string,
    where: string,
    params: unknown[],
    keepAll = false,
    table = 'user_events',
  ): Promise<CountRow[]> {
    const rows = await this.db.query<{ key: string; count: string }[]>(
      `SELECT ${expr} AS key, COUNT(*) AS count FROM ${table}
       WHERE ${where} ${keepAll ? '' : `AND NULLIF(${expr}, '') IS NOT NULL`}
       GROUP BY 1 ORDER BY count DESC, key LIMIT ${keepAll ? 50 : 15}`,
      params,
    );
    return rows.map((r) => ({ key: String(r.key), count: n(r.count) }));
  }

  /** Top values inside a JSON array field of the search payload. */
  private async countByArray(
    field: 'listingCategory' | 'listingSubType' | 'amenities',
    where: string,
    params: unknown[],
  ): Promise<CountRow[]> {
    const rows = await this.db.query<{ key: string; count: string }[]>(
      `SELECT v AS key, COUNT(*) AS count
       FROM user_events, jsonb_array_elements_text(
         CASE WHEN jsonb_typeof(data->'${field}') = 'array' THEN data->'${field}' ELSE '[]'::jsonb END
       ) AS v
       WHERE ${where}
       GROUP BY 1 ORDER BY count DESC, key LIMIT 20`,
      params,
    );
    return rows.map((r) => ({ key: r.key, count: n(r.count) }));
  }
}
