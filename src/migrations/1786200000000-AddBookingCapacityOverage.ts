import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `bookings.capacity_overage` — why an otherwise-instant booking became a
 * host-approval request.
 *
 * A party that exceeds a maximum the host set (guests, stalls, units) is no
 * longer refused outright; it is created as a `request` for the host to
 * approve. This column records what was asked for and what the host's limit
 * was, frozen at purchase — the host can edit their capacity the next day and
 * the approval screen must still show the numbers the decision was made on.
 *
 * jsonb rather than six columns: it is null on virtually every row, it is read
 * as a unit, and the table already keeps `price_breakdown` and
 * `cancellation_policy_snapshot` the same way. Nullable, so there is nothing
 * to backfill and `null` unambiguously means "no overage".
 */
export class AddBookingCapacityOverage1786200000000 implements MigrationInterface {
  name = 'AddBookingCapacityOverage1786200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "capacity_overage" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "capacity_overage"`,
    );
  }
}
