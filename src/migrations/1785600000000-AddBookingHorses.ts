import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `booking_horses` — the saved horses on a booking, one row each.
 *
 * `bookings.saved_horse_id` could only ever hold one uuid, so a traveler who
 * selected two horses stored `horse_count: 2` alongside a single identified
 * horse and the host saw one set of details. That column is kept in step with
 * `ordinal = 0` so clients still reading `savedHorseId` are unaffected.
 *
 * Existing bookings are backfilled, so host-facing reads return the same horse
 * through the new path from the moment this runs — no window where a booking
 * has a `saved_horse_id` but an empty `horses` array.
 *
 * No FK on `horse_id`: saved horses are elements of the untyped
 * `traveler_profiles.horses` jsonb array, not rows anywhere.
 */
export class AddBookingHorses1785600000000 implements MigrationInterface {
  name = 'AddBookingHorses1785600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "booking_horses" (
        "booking_id" uuid NOT NULL,
        "horse_id" uuid NOT NULL,
        "ordinal" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_booking_horses" PRIMARY KEY ("booking_id", "horse_id"),
        CONSTRAINT "FK_booking_horses_booking" FOREIGN KEY ("booking_id")
          REFERENCES "bookings"("id") ON DELETE CASCADE
      )
    `);

    // Resolving a horse back to the bookings that carry it gates the
    // horse-by-id endpoint's host visibility check.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_booking_horses_horse_id"
       ON "booking_horses" ("horse_id")`,
    );

    // Backfill the single-horse column. ON CONFLICT keeps the migration
    // re-runnable if it is ever applied over a partially populated table.
    await queryRunner.query(`
      INSERT INTO "booking_horses" ("booking_id", "horse_id", "ordinal")
      SELECT "id", "saved_horse_id", 0
      FROM "bookings"
      WHERE "saved_horse_id" IS NOT NULL
      ON CONFLICT ("booking_id", "horse_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // `bookings.saved_horse_id` still holds the first horse of every booking,
    // so dropping this table loses only the second and later selections.
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_booking_horses_horse_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "booking_horses"`);
  }
}
