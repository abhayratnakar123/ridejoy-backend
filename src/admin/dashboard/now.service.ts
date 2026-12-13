import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class NowService {
  constructor(private readonly dataSource: DataSource) {}

  async snapshot() {
    const [today, prior, upcoming] = await Promise.all([
      this.dayCounts(0),
      this.dayCounts(1),
      this.upcoming(),
    ]);
    return {
      today,
      // A bare number tells an operator nothing about whether today is unusual.
      comparison: {
        bookings: delta(today.bookings, prior.bookings),
        valueCents: delta(today.valueCents, prior.valueCents),
        newListings: delta(today.newListings, prior.newListings),
        newUsers: delta(today.newUsers, prior.newUsers),
      },
      upcoming,
    };
  }

  private async dayCounts(daysAgo: number) {
    const [row] = await this.dataSource.query<
      Array<{
        bookings: string;
        value_cents: string;
        new_listings: string;
        new_users: string;
      }>
    >(
      `WITH win AS (
         SELECT date_trunc('day', now() AT TIME ZONE 'utc') - ($1 || ' days')::interval AS s
       )
       SELECT
         (SELECT COUNT(*)::text FROM bookings, win WHERE created_at >= win.s AND created_at < win.s + interval '1 day' AND status <> 'cancelled') AS bookings,
         (SELECT COALESCE(SUM(total_cents),0)::text FROM bookings, win WHERE created_at >= win.s AND created_at < win.s + interval '1 day' AND status <> 'cancelled') AS value_cents,
         (SELECT COUNT(*)::text FROM listings, win WHERE created_at >= win.s AND created_at < win.s + interval '1 day') AS new_listings,
         (SELECT COUNT(*)::text FROM users, win WHERE created_at >= win.s AND created_at < win.s + interval '1 day' AND deleted_at IS NULL) AS new_users`,
      [daysAgo],
    );
    return {
      bookings: Number(row?.bookings ?? 0),
      valueCents: Number(row?.value_cents ?? 0),
      newListings: Number(row?.new_listings ?? 0),
      newUsers: Number(row?.new_users ?? 0),
    };
  }

  private async upcoming() {
    // Same UTC-explicit "today" as dayCounts(): bare CURRENT_DATE resolves in
    // whatever timezone the Postgres session happens to have.
    const [row] = await this.dataSource.query<Array<Record<string, string>>>(
      `WITH today AS (SELECT (now() AT TIME ZONE 'utc')::date AS d)
       SELECT
         COUNT(*) FILTER (WHERE check_in_date  = today.d)::text AS today_arrivals,
         COUNT(*) FILTER (WHERE check_out_date = today.d)::text AS today_departures,
         COUNT(*) FILTER (WHERE check_in_date <= today.d AND check_out_date >= today.d)::text AS today_reservations,
         COUNT(*) FILTER (WHERE check_in_date  = today.d + 1)::text AS tomorrow_arrivals,
         COUNT(*) FILTER (WHERE check_out_date = today.d + 1)::text AS tomorrow_departures,
         COUNT(*) FILTER (WHERE check_in_date <= today.d + 1 AND check_out_date >= today.d + 1)::text AS tomorrow_reservations,
         COUNT(*) FILTER (WHERE check_in_date  BETWEEN today.d AND today.d + 6)::text AS next7_arrivals,
         COUNT(*) FILTER (WHERE check_out_date BETWEEN today.d AND today.d + 6)::text AS next7_departures,
         COUNT(*) FILTER (WHERE check_in_date <= today.d + 6 AND check_out_date >= today.d)::text AS next7_reservations
       FROM bookings, today WHERE status <> 'cancelled'`,
    );
    return {
      today: toWindow(row, 'today'),
      tomorrow: toWindow(row, 'tomorrow'),
      next7Days: toWindow(row, 'next7'),
    };
  }
}

/** Percentage change, or null when the prior period was zero — "+∞%" is noise. */
export function delta(now: number, prior: number): number | null {
  if (prior === 0) return null;
  return Math.round(((now - prior) / prior) * 100);
}

/** One operations window out of the flat row `upcoming()` selects. */
export function toWindow(
  row: Record<string, string> | undefined,
  prefix: 'today' | 'tomorrow' | 'next7',
): { arrivals: number; departures: number; reservations: number } {
  return {
    arrivals: Number(row?.[`${prefix}_arrivals`] ?? 0),
    departures: Number(row?.[`${prefix}_departures`] ?? 0),
    reservations: Number(row?.[`${prefix}_reservations`] ?? 0),
  };
}
