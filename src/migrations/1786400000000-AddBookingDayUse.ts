import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Day-experience listings sell a single date, not a stay.
 *
 * Those bookings are still stored with `check_out_date = check_in_date + 1 day`
 * because every availability query reads a half-open range and an empty range
 * would slip past both the host's blackouts and the next traveler's overlap
 * check. This column records that the extra day is bookkeeping, so the API and
 * the confirmation emails can show the one date the traveler actually picked.
 *
 * No backfill: an existing one-night booking is a real overnight stay as far as
 * anything here knows, and guessing would relabel it.
 */
export class AddBookingDayUse1786400000000 implements MigrationInterface {
  name = 'AddBookingDayUse1786400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "is_day_use" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "is_day_use"`,
    );
  }
}
