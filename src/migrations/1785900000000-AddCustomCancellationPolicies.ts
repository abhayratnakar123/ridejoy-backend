import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Custom cancellation policies (SOW 2.2) — a two-level model.
 *
 * A host sets a default policy from their profile: one of the three RideJoy
 * presets, or a custom refund ladder that an admin reviews. Every listing they
 * create inherits that default; a listing may override it with a different
 * preset or its own reviewed ladder. Cancellations under a custom policy are
 * settled by an admin rather than refunding automatically.
 *
 * Five decisions are baked into this schema:
 *
 * 1. The host level keys on `users.id`, not on a business table. `users` is
 *    the only row EVERY host is guaranteed to have — `business_profiles` is
 *    written only by a completed onboarding form and `business_hosts` only by
 *    the business-host flow, so a plain individual host has neither.
 *
 * 2. Both levels live in one table, separated by `scope`. They share every
 *    column, the review workflow and the admin queue; only the attachment
 *    differs. A check constraint keeps `property_id` and `scope` in step.
 *
 * 3. Policies are versioned and append-only. Editing an approved policy
 *    inserts a new `pending` row; the approved one keeps applying until the
 *    new one clears review, then flips to `superseded` rather than being
 *    deleted. That is what makes "copy at creation" work without duplicating
 *    rows: a listing pointing at version N stays at N when the host approves
 *    N+1, because approving only moves the HOST's pointer. So a `superseded`
 *    row must stay resolvable forever — only `rejected` disqualifies.
 *
 * 4. `properties.cancellation_preset` is a typed column rather than another
 *    key in the untyped `rules` jsonb, because `PropertiesService.update`
 *    replaces `rules` wholesale and would silently drop a policy on any PATCH
 *    that omitted it. `rules.cancellationPolicy` stays readable as a legacy
 *    fallback for listings created before this.
 *
 * 5. Adjudication gets its own table instead of a new `bookings.status` value.
 *    `disputed` already means "Stripe refund failed, needs manual fix" and
 *    drives GET /admin/bookings/disputed; reusing it would overload that, and
 *    adding a status would ripple through every `status IN (...)` filter in
 *    the booking endpoints, crons, dashboard and analytics.
 *
 * Every existing listing keeps its preset and needs NO backfill: a null
 * pointer on both `properties` columns means "fall through to the legacy
 * `rules` value", which is exactly what those listings already hold.
 *
 * `users`, `properties` and `cancellation_policies` reference each other, so
 * the table is created first and the pointer columns added after — and
 * `down()` must drop those columns before the table.
 */
export class AddCustomCancellationPolicies1785900000000
  implements MigrationInterface
{
  name = 'AddCustomCancellationPolicies1785900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "cancellation_policy_scope_enum" AS ENUM ('host', 'listing');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "cancellation_policy_status_enum" AS ENUM ('pending', 'approved', 'rejected', 'superseded');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "refund_adjudication_status_enum" AS ENUM ('pending', 'settling', 'settled', 'failed');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cancellation_policies" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "scope" "cancellation_policy_scope_enum" NOT NULL,
        "host_id" uuid NOT NULL,
        "property_id" uuid,
        "version" integer NOT NULL,
        "status" "cancellation_policy_status_enum" NOT NULL DEFAULT 'pending',
        "tiers" jsonb NOT NULL,
        "notes" text,
        "non_refundable_deposit_cents" integer NOT NULL DEFAULT 0,
        "submitted_at" TIMESTAMP NOT NULL DEFAULT now(),
        "reviewed_at" TIMESTAMP,
        "reviewed_by_admin_id" uuid,
        "rejection_reason" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cancellation_policies" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_cancellation_policies_scope_property"
          CHECK (("scope" = 'listing') = ("property_id" IS NOT NULL))
      )
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "cancellation_policies"
          ADD CONSTRAINT "FK_cancellation_policies_host"
          FOREIGN KEY ("host_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "cancellation_policies"
          ADD CONSTRAINT "FK_cancellation_policies_property"
          FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "cancellation_policies"
          ADD CONSTRAINT "FK_cancellation_policies_admin"
          FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    // At most one open submission and one policy in force, per level. These
    // are the guarantee behind the 409 the host API returns on a second
    // submit, and behind "the approved row" being singular everywhere.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cancellation_policies_host_pending" ON "cancellation_policies" ("host_id") WHERE "scope" = 'host' AND "status" = 'pending'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cancellation_policies_host_approved" ON "cancellation_policies" ("host_id") WHERE "scope" = 'host' AND "status" = 'approved'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cancellation_policies_listing_pending" ON "cancellation_policies" ("property_id") WHERE "scope" = 'listing' AND "status" = 'pending'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cancellation_policies_listing_approved" ON "cancellation_policies" ("property_id") WHERE "scope" = 'listing' AND "status" = 'approved'`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cancellation_policies_host" ON "cancellation_policies" ("host_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cancellation_policies_property" ON "cancellation_policies" ("property_id")`,
    );
    // The admin queue's keyset: filter by status, page by (submitted_at, id).
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_cancellation_policies_status_submitted" ON "cancellation_policies" ("status", "submitted_at", "id")`,
    );

    // ── Host-level pointers ────────────────────────────────────────────────
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_cancellation_preset" character varying(16) NOT NULL DEFAULT 'flexible'`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_cancellation_policy_id" uuid`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "users"
          ADD CONSTRAINT "FK_users_default_cancellation_policy"
          FOREIGN KEY ("default_cancellation_policy_id") REFERENCES "cancellation_policies"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    // ── Listing-level pointers ─────────────────────────────────────────────
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "cancellation_policy_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "cancellation_preset" character varying(16)`,
    );
    // Discriminator, not decoration: a frozen inherited preset and a
    // deliberate per-listing preset override are the same string in
    // "cancellation_preset", so without this column "apply to all my
    // listings" cannot tell which listings it is allowed to move.
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "cancellation_policy_source" character varying(16) NOT NULL DEFAULT 'inherited'`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "properties"
          ADD CONSTRAINT "FK_properties_cancellation_policy"
          FOREIGN KEY ("cancellation_policy_id") REFERENCES "cancellation_policies"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_properties_cancellation_policy" ON "properties" ("cancellation_policy_id")`,
    );

    // ── Booking snapshot ───────────────────────────────────────────────────
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "cancellation_policy_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "cancellation_policy_snapshot" jsonb`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "bookings"
          ADD CONSTRAINT "FK_bookings_cancellation_policy"
          FOREIGN KEY ("cancellation_policy_id") REFERENCES "cancellation_policies"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    // ── Refund adjudication ────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "booking_refund_adjudications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "booking_id" uuid NOT NULL,
        "policy_id" uuid,
        "policy_snapshot" jsonb NOT NULL,
        "total_cents" integer NOT NULL,
        "suggested_refund_cents" integer NOT NULL,
        "days_until_check_in" integer NOT NULL,
        "cancelled_by" character varying(16) NOT NULL,
        "cancel_reason" text,
        "status" "refund_adjudication_status_enum" NOT NULL DEFAULT 'pending',
        "decided_refund_cents" integer,
        "decision_notes" text,
        "decided_at" TIMESTAMP,
        "decided_by_admin_id" uuid,
        "failure_reason" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_booking_refund_adjudications" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "booking_refund_adjudications"
          ADD CONSTRAINT "FK_booking_refund_adjudications_booking"
          FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "booking_refund_adjudications"
          ADD CONSTRAINT "FK_booking_refund_adjudications_policy"
          FOREIGN KEY ("policy_id") REFERENCES "cancellation_policies"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "booking_refund_adjudications"
          ADD CONSTRAINT "FK_booking_refund_adjudications_admin"
          FOREIGN KEY ("decided_by_admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);

    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_booking_refund_adjudications_booking" ON "booking_refund_adjudications" ("booking_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_booking_refund_adjudications_status_created" ON "booking_refund_adjudications" ("status", "created_at", "id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_booking_refund_adjudications_status_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_booking_refund_adjudications_booking"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_refund_adjudications" DROP CONSTRAINT IF EXISTS "FK_booking_refund_adjudications_admin"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_refund_adjudications" DROP CONSTRAINT IF EXISTS "FK_booking_refund_adjudications_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_refund_adjudications" DROP CONSTRAINT IF EXISTS "FK_booking_refund_adjudications_booking"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "booking_refund_adjudications"`,
    );

    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "FK_bookings_cancellation_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "cancellation_policy_snapshot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "cancellation_policy_id"`,
    );

    // Pointer columns go before the table they reference — these are the
    // circular FKs.
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_properties_cancellation_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT IF EXISTS "FK_properties_cancellation_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "cancellation_policy_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "cancellation_preset"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "cancellation_policy_id"`,
    );

    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "FK_users_default_cancellation_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "default_cancellation_policy_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "default_cancellation_preset"`,
    );

    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_cancellation_policies_status_submitted"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_cancellation_policies_property"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_cancellation_policies_host"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_cancellation_policies_listing_approved"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_cancellation_policies_listing_pending"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_cancellation_policies_host_approved"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_cancellation_policies_host_pending"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cancellation_policies" DROP CONSTRAINT IF EXISTS "FK_cancellation_policies_admin"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cancellation_policies" DROP CONSTRAINT IF EXISTS "FK_cancellation_policies_property"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cancellation_policies" DROP CONSTRAINT IF EXISTS "FK_cancellation_policies_host"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "cancellation_policies"`);

    await queryRunner.query(
      `DROP TYPE IF EXISTS "refund_adjudication_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "cancellation_policy_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "cancellation_policy_scope_enum"`,
    );
  }
}
