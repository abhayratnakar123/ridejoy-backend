import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPartialRefundAndRefundAmount1781200000000 implements MigrationInterface {
  name = 'AddPartialRefundAndRefundAmount1781200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Postgres does not allow ALTER TYPE ... ADD VALUE inside a transaction,
    // so we use the create-new / swap / drop pattern instead.
    await queryRunner.query(`ALTER TYPE "public"."bookings_payment_status_enum" RENAME TO "bookings_payment_status_enum_old"`);
    await queryRunner.query(`CREATE TYPE "public"."bookings_payment_status_enum" AS ENUM('pending', 'succeeded', 'failed', 'refunded', 'partial_refund')`);
    await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "payment_status" DROP DEFAULT`);
    await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "payment_status" TYPE "public"."bookings_payment_status_enum" USING "payment_status"::"text"::"public"."bookings_payment_status_enum"`);
    await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "payment_status" SET DEFAULT 'pending'`);
    await queryRunner.query(`DROP TYPE "public"."bookings_payment_status_enum_old"`);

    await queryRunner.query(`ALTER TABLE "bookings" ADD "refund_amount_cents" integer NOT NULL DEFAULT 0`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN "refund_amount_cents"`);

    // Convert any partial_refund rows to refunded before removing the enum value
    await queryRunner.query(`UPDATE "bookings" SET "payment_status" = 'refunded' WHERE "payment_status" = 'partial_refund'`);
    await queryRunner.query(`ALTER TYPE "public"."bookings_payment_status_enum" RENAME TO "bookings_payment_status_enum_old"`);
    await queryRunner.query(`CREATE TYPE "public"."bookings_payment_status_enum" AS ENUM('pending', 'succeeded', 'failed', 'refunded')`);
    await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "payment_status" DROP DEFAULT`);
    await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "payment_status" TYPE "public"."bookings_payment_status_enum" USING "payment_status"::"text"::"public"."bookings_payment_status_enum"`);
    await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "payment_status" SET DEFAULT 'pending'`);
    await queryRunner.query(`DROP TYPE "public"."bookings_payment_status_enum_old"`);
  }
}
