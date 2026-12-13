import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-unit booking inventory.
 *
 * Until now a property was all-or-nothing: any single booking consumed the
 * whole place, so the first guest to book a 10-stall barn sold out the other
 * nine. These four columns let availability be counted instead of flagged.
 *
 * - `properties.units_total` — independently bookable rooms / cabins / stalls.
 *   NOT NULL DEFAULT 1 so every existing property keeps behaving exactly as it
 *   did (one booking fills it) until a host says otherwise. Once a host raises
 *   it, `properties.base_price` is the PER-UNIT nightly rate.
 * - `properties.guests_per_unit` — optional cap on guests in one unit. NULL
 *   leaves the gate off, so nothing changes for existing rows;
 *   `guest_capacity` keeps meaning the whole property.
 * - `bookings.units_count` — units this booking occupies. DEFAULT 1 matches
 *   what every historical booking meant.
 * - `property_calendars.is_auto_blocked` — distinguishes "sold out" from "the
 *   host blacked this date out". Backfilled from the `Booking <id>` note the
 *   old auto-block path wrote, so existing automatic blocks are recognised and
 *   a cancellation doesn't wipe a host's own blackout dates.
 */
export class AddUnitInventory1785000000000 implements MigrationInterface {
  name = 'AddUnitInventory1785000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "units_total" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "guests_per_unit" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "units_count" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_calendars" ADD COLUMN IF NOT EXISTS "is_auto_blocked" boolean NOT NULL DEFAULT false`,
    );

    // A property can't have fewer than one unit — guards against a bad host
    // edit turning every date into "sold out".
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "chk_properties_units_total_positive" CHECK ("units_total" >= 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "chk_bookings_units_count_positive" CHECK ("units_count" >= 1)`,
    );

    // Existing automatic blocks were only identifiable by the note the old
    // confirm path wrote. Rows blocked on an already-existing calendar row
    // never got that note, so they stay flagged as host blocks — the safe
    // direction to be wrong in (a stale block is visible and fixable by the
    // host; an erased blackout date is not).
    await queryRunner.query(
      `UPDATE "property_calendars"
         SET "is_auto_blocked" = true
       WHERE "is_blocked" = true
         AND "notes" LIKE 'Booking %'`,
    );

    // The per-date usage sum in AvailabilityService filters on
    // (property_id, check_in_date, check_out_date, status) for every search
    // hit and every checkout step.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_bookings_property_dates_status"
         ON "bookings" ("property_id", "check_in_date", "check_out_date", "status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_bookings_property_dates_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "chk_bookings_units_count_positive"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT IF EXISTS "chk_properties_units_total_positive"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_calendars" DROP COLUMN IF EXISTS "is_auto_blocked"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "units_count"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "guests_per_unit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "units_total"`,
    );
  }
}
