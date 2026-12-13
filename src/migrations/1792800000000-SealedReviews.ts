import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Double-blind reviews: a review is `sealed` (hidden) until both the traveler
 * and the host have reviewed the stay, or 14 days after checkout.
 */
export class SealedReviews1792800000000 implements MigrationInterface {
  name = 'SealedReviews1792800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."reviews_status_enum" ADD VALUE IF NOT EXISTS 'sealed'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres can't drop an enum value; reveal anything still sealed instead.
    await queryRunner.query(
      `UPDATE reviews SET status = 'published', published_at = now() WHERE status::text = 'sealed'`,
    );
  }
}
