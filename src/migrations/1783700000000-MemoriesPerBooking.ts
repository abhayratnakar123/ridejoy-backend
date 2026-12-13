import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Make stay memories one-per-booking instead of effectively one-per-listing, so
 * a repeat guest shares a separate memory for each stay at the same property.
 *
 * Mirrors ReviewsPerBookingUnique1783200000000. The partial predicate keeps
 * legacy rows (null booking_id, created before `bookingId` became required on
 * the create DTO) out of the constraint rather than blocking the migration.
 */
export class MemoriesPerBooking1783700000000 implements MigrationInterface {
  name = 'MemoriesPerBooking1783700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Collapse any pre-existing duplicates before the unique index goes on,
    // otherwise creating it fails on legacy data. Keeps the oldest memory per
    // (author, booking) — the first one they shared — and removes the rest.
    await queryRunner.query(
      `DELETE FROM "stay_memories" a
         USING "stay_memories" b
       WHERE a."booking_id" IS NOT NULL
         AND a."booking_id" = b."booking_id"
         AND a."author_id" = b."author_id"
         AND (a."created_at" > b."created_at"
              OR (a."created_at" = b."created_at" AND a."id" > b."id"))`,
    );

    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_stay_memories_author_booking"
         ON "stay_memories" ("author_id", "booking_id")
         WHERE "booking_id" IS NOT NULL`,
    );

    // The feed and the per-stay lookup both filter on booking_id.
    await queryRunner.query(
      `CREATE INDEX "IDX_stay_memories_booking" ON "stay_memories" ("booking_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_stay_memories_booking"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_stay_memories_author_booking"`,
    );
  }
}
