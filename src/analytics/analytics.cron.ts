import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * Nightly rollup of the raw `user_events` stream (plus favorites) into
 * `listing_metrics_daily`. Upserts are idempotent on (property_id, day), and
 * each run re-rolls the last 2 days so a missed run self-heals.
 */
@Injectable()
export class AnalyticsCronService {
  private readonly logger = new Logger(AnalyticsCronService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Cron('30 3 * * *') // daily at 03:30, after bookings cleanup at 03:00
  async rollupDailyMetrics(): Promise<void> {
    // Re-roll yesterday and the day before (UTC) so one missed run heals.
    for (const daysAgo of [2, 1]) {
      const day = new Date(Date.now() - daysAgo * 86400000)
        .toISOString()
        .split('T')[0];
      try {
        await this.rollupDay(day);
      } catch (err) {
        this.logger.error(
          `Analytics rollup failed for ${day}: ${(err as Error).message}`,
        );
      }
    }
  }

  /** Rolls one UTC day of events + favorites into listing_metrics_daily. */
  async rollupDay(day: string): Promise<void> {
    // Views from listing_view events, excluding hosts viewing themselves.
    await this.dataSource.query(
      `
      INSERT INTO listing_metrics_daily (property_id, owner_id, day, views)
      SELECT e.subject_id, e.owner_id, $1::date, COUNT(*)
      FROM user_events e
      WHERE e.event_type = 'listing_view'
        AND e.subject_id IS NOT NULL
        AND e.owner_id IS NOT NULL
        AND e.created_at >= $1::date
        AND e.created_at < $1::date + INTERVAL '1 day'
        AND (e.actor_id IS NULL OR e.actor_id <> e.owner_id)
      GROUP BY e.subject_id, e.owner_id
      ON CONFLICT (property_id, day)
        DO UPDATE SET views = EXCLUDED.views
      `,
      [day],
    );

    // Saves from traveler_favorites created that day.
    await this.dataSource.query(
      `
      INSERT INTO listing_metrics_daily (property_id, owner_id, day, saves)
      SELECT f.property_id, p.owner_id, $1::date, COUNT(*)
      FROM traveler_favorites f
      JOIN properties p ON p.id = f.property_id
      WHERE f.created_at >= $1::date
        AND f.created_at < $1::date + INTERVAL '1 day'
      GROUP BY f.property_id, p.owner_id
      ON CONFLICT (property_id, day)
        DO UPDATE SET saves = EXCLUDED.saves
      `,
      [day],
    );

    this.logger.log(`Analytics rollup complete for ${day}`);
  }
}
