import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ACTIVE_TICKET_STATUSES } from '../../contact/contact-ticket.constants';

/** A metric the console may not be able to measure yet.
 *
 *  `tracked: false` means no instrumentation exists — not that the value is
 *  zero. The distinction is the whole point: this console previously rendered
 *  three hardcoded zeros in the same styling as four real queries, so a quiet
 *  day and a never-implemented metric looked identical. */
/** A discriminated union, not a flat shape: `{ value: 5, tracked: false }` and
 *  `{ value: null, tracked: true }` are both nonsense, and this makes them
 *  unrepresentable rather than merely discouraged. It also narrows for the
 *  consumer — inside `if (metric.tracked)` the value IS a number, so a panel
 *  cannot accidentally render an untracked metric as a figure. */
export type TrackedMetric = { value: number; tracked: true };
/** `note` is required here so the UI never has to invent its own excuse. */
export type UntrackedMetric = { value: null; tracked: false; note: string };
export type HealthMetric = TrackedMetric | UntrackedMetric;

/** A metric backed by a real query. */
export function trackedMetric(value: number): TrackedMetric {
  return { value, tracked: true };
}

/** A metric with no instrumentation, or too little data to be meaningful.
 *  `value` stays null — never 0 — so a quiet day and an unmeasured one can
 *  never be confused on the dashboard. */
export function untrackedMetric(note: string): UntrackedMetric {
  return { value: null, tracked: false, note };
}

/** A ratio as a whole percent. With nothing to divide by, the honest answer
 *  is "not measurable", not 0% (and never NaN). */
export function percentMetric(
  numerator: number,
  denominator: number,
  note: string,
): HealthMetric {
  if (denominator === 0) return untrackedMetric(note);
  return trackedMetric(Math.round((numerator / denominator) * 100));
}

/** A duration Postgres returns as a numeric string, or null when there were no
 *  rows to take it over. `'0.0'` is a real (instant) answer, not an absence. */
export function hoursMetric(value: string | null, note: string): HealthMetric {
  return value === null ? untrackedMetric(note) : trackedMetric(Number(value));
}

@Injectable()
export class HealthService {
  constructor(private readonly dataSource: DataSource) {}

  async snapshot() {
    const [row] = await this.dataSource.query<
      Array<Record<string, string | null>>
    >(
      `SELECT
         (SELECT COUNT(*)::text FROM listings WHERE status = 'published') AS active_listings,
         (SELECT COUNT(DISTINCT host_id)::text FROM listings WHERE status = 'published') AS active_hosts,
         (SELECT COUNT(*)::text FROM listings WHERE status <> 'draft') AS non_draft_listings,
         (SELECT ROUND((PERCENTILE_CONT(0.5) WITHIN GROUP (
             ORDER BY EXTRACT(EPOCH FROM COALESCE(host_approved_at, host_declined_at) - created_at) / 3600
           ))::numeric, 1)::text
            FROM bookings
           WHERE COALESCE(host_approved_at, host_declined_at) IS NOT NULL) AS median_host_response_hours,
         (SELECT COUNT(*)::text FROM contact_queries WHERE status::text = ANY($1::text[])) AS open_tickets,
         (SELECT COUNT(*)::text FROM contact_queries
           WHERE status::text = ANY($1::text[]) AND priority IN ('high','urgent')) AS high_priority_open`,
      [ACTIVE_TICKET_STATUSES],
    );
    const activeListings = Number(row.active_listings);
    return {
      marketplace: {
        activeHosts: trackedMetric(Number(row.active_hosts)),
        activeListings: trackedMetric(activeListings),
        bookableListingsPct: percentMetric(
          activeListings,
          Number(row.non_draft_listings),
          'No submitted listings yet',
        ),
        // Measured on request-to-book bookings: how long the host took to
        // approve or decline. Conversations were too few to average.
        avgHostResponse: hoursMetric(
          row.median_host_response_hours,
          'No host has answered a request yet',
        ),
        // user_events does log raw search_performed / listing_view rows, but
        // nothing joins them to bookings into a conversion rate — there is no
        // session-to-booking attribution pipeline. Reporting a computed 0%
        // here would overstate what is actually measured.
        searchToBooking: untrackedMetric(
          'Search and listing-view events are logged, but nothing attributes them to a resulting booking yet',
        ),
      },
      support: {
        openTickets: trackedMetric(Number(row.open_tickets)),
        highPriorityOpen: trackedMetric(Number(row.high_priority_open)),
        // first_response_at exists on contact_queries, but only 1 of 7
        // tickets has it set — a median over one data point is not a median.
        medianFirstResponse: untrackedMetric(
          'Only a handful of tickets carry a first-response time',
        ),
      },
    };
  }
}
