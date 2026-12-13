import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Which recurring day-experience time slot a booking claimed, snapshotted at
 * creation from the listing's `recurringSchedule.slots` (see
 * `experienceSlotsOf` in `src/availability/availability.service.ts`).
 *
 * Frozen on the booking rather than re-derived from the listing's current
 * slots, so a host editing slots later can't retroactively change what an
 * existing booking says it booked — same reasoning as `capacity_overage`.
 *
 * Null for every booking on a listing with no slots configured, which is the
 * overwhelming majority; no backfill needed.
 */
export class AddBookingSlotTime1790574185686 implements MigrationInterface {
  name = 'AddBookingSlotTime1790574185686';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "slot_start_time" character varying(5)`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "slot_end_time" character varying(5)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "slot_end_time"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "slot_start_time"`,
    );
  }
}
