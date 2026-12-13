import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records that the Release of Liability agreement was accepted.
 *
 * - `properties`: the host accepts while creating the listing.
 * - `bookings`: the traveler accepts when booking.
 *
 * NULL means "not accepted yet". Existing rows stay NULL — nothing is
 * backfilled, since none of them were ever shown the agreement. Nothing
 * enforces the value yet; it is record-only.
 */
export class AddReleaseOfLiabilityAcceptance1786700000000 implements MigrationInterface {
  name = 'AddReleaseOfLiabilityAcceptance1786700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "release_of_liability_accepted_at" TIMESTAMP`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "release_of_liability_accepted_at" TIMESTAMP`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "release_of_liability_accepted_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "release_of_liability_accepted_at"`,
    );
  }
}
