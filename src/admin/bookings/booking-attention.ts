/**
 * The ways a booking needs a human. One definition, read by both the
 * dashboard's Bookings group and the bookings list filter, so the number on
 * the dashboard and the rows behind its link cannot disagree.
 */
export const BOOKING_ATTENTION_KINDS = [
  'host_overdue',
  'payment_failed',
] as const;
export type BookingAttentionKind = (typeof BOOKING_ATTENTION_KINDS)[number];

/** What the list filter accepts: one kind, or either. */
export type BookingAttentionFilter = BookingAttentionKind | 'any';

/** A request-to-book the host has not answered inside this is overdue. */
export const HOST_RESPONSE_TARGET_HOURS = 24;

/** `alias` is always a code constant naming the bookings table, never input. */
export function bookingAttentionSql(
  filter: BookingAttentionFilter,
  alias: string,
): string {
  const clauses: Record<BookingAttentionKind, string> = {
    // created_at is `timestamp without time zone` holding UTC. A bare now()
    // compares in the session zone and under-reports age by the UTC offset.
    host_overdue: `(${alias}.status = 'awaiting_host' AND ${alias}.created_at < (now() AT TIME ZONE 'utc') - interval '${HOST_RESPONSE_TARGET_HOURS} hours')`,
    // The expiry cron cancels an abandoned checkout and marks its payment
    // failed in the same write. Those resolved themselves; only a booking
    // still live with a failed payment needs anyone.
    payment_failed: `(${alias}.payment_status = 'failed' AND ${alias}.status <> 'cancelled')`,
  };
  return filter === 'any'
    ? `(${clauses.host_overdue} OR ${clauses.payment_failed})`
    : clauses[filter];
}
