import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingStripeColumns1779500000000 implements MigrationInterface {
  name = 'AddBookingStripeColumns1779500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. Add new enum values to bookings_status_enum ────────────────────────
    // PostgreSQL requires recreating the enum type to add values safely
    await queryRunner.query(
      `ALTER TYPE "bookings_status_enum" ADD VALUE IF NOT EXISTS 'awaiting_host'`,
    );

    // ── 2. Create bookings_type_enum ──────────────────────────────────────────
    await queryRunner.query(
      `DO $$ BEGIN
        CREATE TYPE "bookings_type_enum" AS ENUM ('instant', 'request');
      EXCEPTION WHEN duplicate_object THEN null; END $$`,
    );

    // ── 3. Add new columns to bookings ────────────────────────────────────────
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "property_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "host_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "booking_type" "bookings_type_enum" NOT NULL DEFAULT 'instant'`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "base_amount_cents" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "service_fees_cents" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "currency" character varying(8) NOT NULL DEFAULT 'usd'`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "guest_count" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "stripe_client_secret" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "notes" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMP`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "host_approved_at" TIMESTAMP`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "host_declined_at" TIMESTAMP`,
    );

    // Make listing_id nullable (was NOT NULL in old schema)
    await queryRunner.query(
      `ALTER TABLE "bookings" ALTER COLUMN "listing_id" DROP NOT NULL`,
    );

    // ── 4. Indexes ─────────────────────────────────────────────────────────────
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_bookings_property_id" ON "bookings" ("property_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_bookings_host_id" ON "bookings" ("host_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_bookings_availability" ON "bookings" ("property_id", "status", "check_in_date", "check_out_date")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_bookings_availability"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_bookings_host_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_bookings_property_id"`);

    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "host_declined_at"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "host_approved_at"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "confirmed_at"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "notes"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "stripe_client_secret"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "guest_count"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "currency"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "service_fees_cents"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "base_amount_cents"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "booking_type"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "host_id"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "property_id"`);

    await queryRunner.query(`DROP TYPE IF EXISTS "bookings_type_enum"`);
  }
}
