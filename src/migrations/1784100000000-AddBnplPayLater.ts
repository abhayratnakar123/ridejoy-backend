import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pay-later (BNPL) support on bookings.
 *
 * - `payment_status` gains `processing`: BNPL settles asynchronously, so a
 *   booking can sit accepted-but-not-settled for minutes.
 * - `payment_method` records what actually settled the charge (`card`, `affirm`,
 *   `klarna`, `cashapp`), so ops can recognise a BNPL-financed booking before
 *   touching a refund — those refunds are async and, on Affirm, non-cancellable.
 *
 * No backfill: `payment_method` is null for existing rows, which is accurate —
 * we never recorded it before, and inferring `card` retroactively would be a
 * guess written into a payments record.
 */
export class AddBnplPayLater1784100000000 implements MigrationInterface {
  name = 'AddBnplPayLater1784100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Postgres 12+ permits ADD VALUE inside a transaction as long as the new
    // value isn't *used* in the same transaction. This migration only adds it.
    await queryRunner.query(
      `ALTER TYPE "bookings_payment_status_enum" ADD VALUE IF NOT EXISTS 'processing' AFTER 'pending'`,
    );

    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "payment_method" character varying(32)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "payment_method"`,
    );

    // Postgres cannot drop a single enum value. Rebuild the type without
    // `processing`, first parking any row still holding it on `pending` so the
    // cast can't fail (such a booking is unsettled, which `pending` also means).
    await queryRunner.query(
      `UPDATE "bookings" SET "payment_status" = 'pending' WHERE "payment_status" = 'processing'`,
    );
    await queryRunner.query(
      `ALTER TYPE "bookings_payment_status_enum" RENAME TO "bookings_payment_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "bookings_payment_status_enum" AS ENUM('pending', 'succeeded', 'failed', 'refunded', 'partial_refund')`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ALTER COLUMN "payment_status" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ALTER COLUMN "payment_status" TYPE "bookings_payment_status_enum" USING "payment_status"::text::"bookings_payment_status_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ALTER COLUMN "payment_status" SET DEFAULT 'pending'`,
    );
    await queryRunner.query(
      `DROP TYPE "bookings_payment_status_enum_old"`,
    );
  }
}
