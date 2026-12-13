import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `booking_groups` — cart checkout: several listings from the same host booked
 * with one Stripe PaymentIntent.
 *
 * Each listing stays an ordinary `bookings` row and points back here through
 * the new nullable `bookings.booking_group_id`. Every existing booking keeps a
 * null group, which is what routes it through the unchanged single-booking
 * code paths.
 *
 * ON DELETE SET NULL: deleting a group must never delete paid bookings.
 */
export class AddBookingGroups1785700000000 implements MigrationInterface {
  name = 'AddBookingGroups1785700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "booking_groups_status_enum" AS ENUM ('pending', 'paid', 'cancelled', 'disputed');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "booking_groups" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "traveler_id" uuid NOT NULL,
        "host_id" uuid NOT NULL,
        "status" "booking_groups_status_enum" NOT NULL DEFAULT 'pending',
        "total_cents" integer NOT NULL DEFAULT 0,
        "currency" character varying(8) NOT NULL DEFAULT 'usd',
        "stripe_payment_intent_id" character varying(128),
        "stripe_client_secret" text,
        "payment_method" character varying(32),
        "hold_expires_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_booking_groups" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_booking_groups_traveler_id"
       ON "booking_groups" ("traveler_id")`,
    );
    // The abandoned-cart cron scans pending groups by hold expiry.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_booking_groups_status_hold"
       ON "booking_groups" ("status", "hold_expires_at")`,
    );

    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "booking_group_id" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_bookings_booking_group_id"
       ON "bookings" ("booking_group_id")`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "bookings"
          ADD CONSTRAINT "FK_bookings_booking_group"
          FOREIGN KEY ("booking_group_id") REFERENCES "booking_groups"("id")
          ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "FK_bookings_booking_group"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_bookings_booking_group_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "booking_group_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_booking_groups_status_hold"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_booking_groups_traveler_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "booking_groups"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "booking_groups_status_enum"`);
  }
}
