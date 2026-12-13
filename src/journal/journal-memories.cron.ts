import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { PushService } from '../services/push/push.service';
import { PushRole } from '../services/push/push-types';

/** Set to false to pause "on this day" memory notifications. */
export const JOURNAL_MEMORIES_ENABLED = true;

interface Due {
  traveler_id: string;
  booking_id: string;
  title: string | null;
  years: number;
}

/**
 * "On this day", like Google Photos: on the anniversary of a stay's check-in,
 * nudge the rider back to that page of their travel journal. One push per
 * rider per day (their most recent anniversary wins).
 */
@Injectable()
export class JournalMemoriesCron {
  private readonly logger = new Logger(JournalMemoriesCron.name);

  constructor(
    private readonly db: DataSource,
    private readonly push: PushService,
  ) {}

  @Cron('20 15 * * *') // 15:20 UTC = 10:20am Eastern
  async run(): Promise<void> {
    if (!JOURNAL_MEMORIES_ENABLED) return;
    const n = await this.sendFor(new Date()).catch((e: unknown) => {
      this.logger.error(`On-this-day memories failed: ${String(e)}`);
      return 0;
    });
    if (n > 0) this.logger.log(`Sent ${n} on-this-day memory push(es)`);
  }

  /** Exposed for tests. */
  async sendFor(now: Date): Promise<number> {
    const today = now.toISOString().slice(0, 10);
    const rows: Due[] = await this.db.query(
      `SELECT DISTINCT ON (b.traveler_id)
              b.traveler_id, b.id AS booking_id, p.title,
              (EXTRACT(YEAR FROM $1::date) - EXTRACT(YEAR FROM b.check_in_date))::int AS years
         FROM bookings b
         JOIN properties p ON p.id = b.property_id
        WHERE b.status::text = 'completed'
          AND b.check_in_date < $1::date
          AND EXTRACT(MONTH FROM b.check_in_date) = EXTRACT(MONTH FROM $1::date)
          AND EXTRACT(DAY FROM b.check_in_date) = EXTRACT(DAY FROM $1::date)
          AND EXTRACT(YEAR FROM b.check_in_date) < EXTRACT(YEAR FROM $1::date)
        ORDER BY b.traveler_id, b.check_in_date DESC`,
      [today],
    );
    let sent = 0;
    for (const r of rows) {
      const ago =
        r.years === 1 ? 'A year ago today' : `${r.years} years ago today`;
      const ok = await this.push
        .sendToUser(r.traveler_id, {
          title: `${ago} 💖`,
          body: `You were at ${r.title ?? 'a RideJoy stay'}. Open your travel journal to relive it.`,
          data: {
            type: 'traveler_journal_memory',
            role: PushRole.traveler,
            bookingId: r.booking_id,
          },
        })
        .then(() => true)
        .catch(() => false);
      if (ok) sent++;
    }
    return sent;
  }
}
