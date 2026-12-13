import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingHoldExpiry1781600000000 implements MigrationInterface {
  name = 'AddBookingHoldExpiry1781600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD "hold_expires_at" TIMESTAMP`,
    );
    // Speeds up the availability/overlap check that filters live pending holds.
    await queryRunner.query(
      `CREATE INDEX "IDX_bookings_hold_expires_at" ON "bookings" ("hold_expires_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_bookings_hold_expires_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN "hold_expires_at"`,
    );
  }
}
