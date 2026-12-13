import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `bookings.host_response_deadline` — when an unanswered request booking is
 * auto-cancelled. Replaces the flat "24h after created_at" rule with a window
 * of 24h / 7 / 14 / 25 days chosen by how far ahead of check-in it was booked.
 *
 * Backfill: request bookings still waiting on the host keep the deadline they
 * were promised under the old rule (created_at + 24h), so nothing already in
 * flight suddenly gets weeks longer — or expires sooner.
 */
export class AddBookingHostResponseDeadline1786300000000
  implements MigrationInterface
{
  name = 'AddBookingHostResponseDeadline1786300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "host_response_deadline" TIMESTAMP`,
    );
    await queryRunner.query(
      `UPDATE "bookings"
          SET "host_response_deadline" = "created_at" + INTERVAL '24 hours'
        WHERE "booking_type" = 'request'
          AND "host_approval_status" = 'pending'
          AND "status" IN ('pending', 'awaiting_host')
          AND "host_response_deadline" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "host_response_deadline"`,
    );
  }
}
