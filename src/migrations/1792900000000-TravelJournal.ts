import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Travel journal & guest book: stickers on a review (guest book stickers or
 * the host's journal stamp), a rider's journal colors, and private trip photos
 * a rider adds to a stay in their journal.
 */
export class TravelJournal1792900000000 implements MigrationInterface {
  name = 'TravelJournal1792900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "stickers" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "journal_theme" jsonb`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "journal_photos" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "booking_id" uuid NOT NULL,
        "url" text NOT NULL,
        "caption" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_journal_photos" PRIMARY KEY ("id"),
        CONSTRAINT "FK_journal_photos_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_journal_photos_booking" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_journal_photos_user_booking" ON "journal_photos" ("user_id", "booking_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "journal_photos"`);
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "journal_theme"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP COLUMN IF EXISTS "stickers"`,
    );
  }
}
