import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Three additions to the reels feature:
 *
 * 1. `memory_saves` — the private "Saved" bookmark, kept apart from
 *    `memory_likes` so un-liking a reel never silently empties the saved tab.
 * 2. `reports.memory_id` — a report can now target a reel. FK is ON DELETE SET
 *    NULL, matching `message_id`: the complaint outlives the content, so an
 *    author cannot erase the moderation record by deleting the video.
 * 3. Report categories that actually describe video (`sexual_content`,
 *    `violence`, `hate_speech`, `spam`, `copyright`) and a
 *    `content_removed` resolution for the takedown itself.
 *
 * The enums are widened by building a new type and swapping the column onto it
 * rather than `ALTER TYPE ... ADD VALUE`: the ADD VALUE form cannot be used by
 * later statements in the same transaction, and migrations here run inside one.
 */
export class AddReelSavesAndVideoReports1784500000000 implements MigrationInterface {
  name = 'AddReelSavesAndVideoReports1784500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "memory_saves" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "memory_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_memory_saves" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_memory_saves_memory_user" UNIQUE ("memory_id", "user_id"),
        CONSTRAINT "FK_memory_saves_memory" FOREIGN KEY ("memory_id")
          REFERENCES "stay_memories"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_memory_saves_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    // The saved tab's exact query: one user's bookmarks, newest first. Same
    // shape as IDX_memory_likes_user, which backs the liked tab.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_memory_saves_user" ON "memory_saves" ("user_id", "created_at" DESC)`,
    );

    await queryRunner.query(
      `ALTER TABLE "reports" ADD COLUMN IF NOT EXISTS "memory_id" uuid`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "reports" ADD CONSTRAINT "FK_reports_memory"
          FOREIGN KEY ("memory_id") REFERENCES "stay_memories"("id") ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$
    `);
    // "every report filed against this reel" — the admin detail view counts
    // them to tell a lone grudge from a pile-on.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_reports_memory" ON "reports" ("memory_id") WHERE "memory_id" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TYPE "reports_category_enum" RENAME TO "reports_category_enum_old"`,
    );
    await queryRunner.query(`
      CREATE TYPE "reports_category_enum" AS ENUM (
        'harassment', 'scam', 'property_damage', 'safety',
        'sexual_content', 'violence', 'hate_speech', 'spam', 'copyright',
        'other'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "reports" ALTER COLUMN "category" TYPE "reports_category_enum"
        USING "category"::text::"reports_category_enum"
    `);
    await queryRunner.query(`DROP TYPE "reports_category_enum_old"`);

    await queryRunner.query(
      `ALTER TYPE "reports_resolution_enum" RENAME TO "reports_resolution_enum_old"`,
    );
    await queryRunner.query(`
      CREATE TYPE "reports_resolution_enum" AS ENUM (
        'refunded', 'warned', 'suspended', 'content_removed', 'no_action', 'other'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "reports" ALTER COLUMN "resolution" TYPE "reports_resolution_enum"
        USING "resolution"::text::"reports_resolution_enum"
    `);
    await queryRunner.query(`DROP TYPE "reports_resolution_enum_old"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Narrowing the enums again would fail on any row already using a new
    // value, so map those rows onto the surviving generic value first.
    await queryRunner.query(`
      UPDATE "reports" SET "category" = 'other'
       WHERE "category"::text IN ('sexual_content', 'violence', 'hate_speech', 'spam', 'copyright')
    `);
    await queryRunner.query(
      `ALTER TYPE "reports_category_enum" RENAME TO "reports_category_enum_new"`,
    );
    await queryRunner.query(`
      CREATE TYPE "reports_category_enum" AS ENUM (
        'harassment', 'scam', 'property_damage', 'safety', 'other'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "reports" ALTER COLUMN "category" TYPE "reports_category_enum"
        USING "category"::text::"reports_category_enum"
    `);
    await queryRunner.query(`DROP TYPE "reports_category_enum_new"`);

    await queryRunner.query(
      `UPDATE "reports" SET "resolution" = 'other' WHERE "resolution"::text = 'content_removed'`,
    );
    await queryRunner.query(
      `ALTER TYPE "reports_resolution_enum" RENAME TO "reports_resolution_enum_new"`,
    );
    await queryRunner.query(`
      CREATE TYPE "reports_resolution_enum" AS ENUM (
        'refunded', 'warned', 'suspended', 'no_action', 'other'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "reports" ALTER COLUMN "resolution" TYPE "reports_resolution_enum"
        USING "resolution"::text::"reports_resolution_enum"
    `);
    await queryRunner.query(`DROP TYPE "reports_resolution_enum_new"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_reports_memory"`);
    await queryRunner.query(
      `ALTER TABLE "reports" DROP CONSTRAINT IF EXISTS "FK_reports_memory"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" DROP COLUMN IF EXISTS "memory_id"`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_memory_saves_user"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "memory_saves"`);
  }
}
