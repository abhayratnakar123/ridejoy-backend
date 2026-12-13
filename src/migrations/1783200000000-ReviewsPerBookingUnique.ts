import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Switch traveler property reviews from one-per-property to one-per-booking, so
 * a repeat guest can review each separate completed stay at the same property.
 *
 * Drops the old `(author_id, property_id)` unique index and adds a
 * `(author_id, booking_id)` one. The partial predicate keeps legacy user-to-user
 * reviews (null booking_id) out of the constraint, and because host→traveler
 * reviews carry a different author_id than the traveler's review of the same
 * booking, both can coexist for one booking.
 */
export class ReviewsPerBookingUnique1783200000000 implements MigrationInterface {
  name = 'ReviewsPerBookingUnique1783200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_reviews_author_property"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_reviews_author_booking" ON "reviews" ("author_id", "booking_id") WHERE "booking_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_reviews_author_booking"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_reviews_author_property" ON "reviews" ("author_id", "property_id") WHERE "property_id" IS NOT NULL`,
    );
  }
}
