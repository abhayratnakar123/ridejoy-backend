import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

interface TrendQueryRow {
  day: string;
  bookings: number;
  value_cents: string;
}

export interface TrendRow {
  day: string;
  bookings: number;
  valueCents: number;
}

/** Converts a raw query row into the series payload shape. `value_cents` is a
 *  `bigint` column, which node-postgres returns as a numeric string rather
 *  than a JS number (to avoid silent precision loss above 2^53) — this turns
 *  it into a real number for the JSON response. `bookings` is an `::int`
 *  column and already arrives as a number, so it passes through unchanged. */
export function toTrendRow(row: TrendQueryRow): TrendRow {
  return {
    day: row.day,
    bookings: row.bookings,
    // camelCase on the wire, matching now/health/attention. The snake_case
    // stays on TrendQueryRow, which mirrors the SQL column names.
    valueCents: Number(row.value_cents),
  };
}

@Injectable()
export class TrendService {
  constructor(private readonly dataSource: DataSource) {}

  async series(days = 30): Promise<TrendRow[]> {
    // generate_series fills empty days; without it a sparse pre-launch dataset
    // draws a chart with holes that reads as missing data rather than no trade.
    const rows = await this.dataSource.query<TrendQueryRow[]>(
      `SELECT d::date::text AS day,
              COALESCE(COUNT(b.id), 0)::int AS bookings,
              COALESCE(SUM(b.total_cents), 0)::bigint AS value_cents
         FROM generate_series(
                date_trunc('day', now() AT TIME ZONE 'utc') - (($1 - 1) || ' days')::interval,
                date_trunc('day', now() AT TIME ZONE 'utc'),
                interval '1 day') d
         LEFT JOIN bookings b ON b.created_at >= d AND b.created_at < d + interval '1 day'
                              -- Same rule as every other booking-backed figure on
                              -- this dashboard: a cancelled booking was never
                              -- collected revenue, and a value series that counts
                              -- it charts money the business never actually took.
                              AND b.status <> 'cancelled'
        GROUP BY d ORDER BY d`,
      [days],
    );
    return rows.map(toTrendRow);
  }
}
