import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Reels: a global, video-first feed over the stay memories travelers already
 * post. No new content table — a reel IS a published `stay_memories` row that
 * contains a video, so the booking-eligibility and moderation rules that make
 * the content trustworthy are inherited rather than reimplemented.
 *
 * Three things this adds:
 *
 * 1. `memory_likes` — `like_count` has existed since the memories feature
 *    shipped but nothing ever wrote to it, so the API has been returning 0 to
 *    every client. The UNIQUE pair is what makes a double-tap idempotent.
 * 2. `stay_memories.has_video` — denormalized so the feed can filter on a
 *    plain boolean. Testing `media @> '[{"type":"video"}]'` per row cannot use
 *    a btree index and would scan the table as the feed grows.
 * 3. A partial index matching the feed query exactly (published + has video,
 *    ordered by the keyset columns), so pagination stays O(limit).
 */
export class CreateReels1784400000000 implements MigrationInterface {
  name = 'CreateReels1784400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "memory_likes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "memory_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_memory_likes" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_memory_likes_memory_user" UNIQUE ("memory_id", "user_id"),
        CONSTRAINT "FK_memory_likes_memory" FOREIGN KEY ("memory_id")
          REFERENCES "stay_memories"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_memory_likes_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    // "which reels has this user liked" — used to stamp viewerHasLiked on a
    // page of feed results in one query.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_memory_likes_user" ON "memory_likes" ("user_id", "created_at" DESC)`,
    );

    await queryRunner.query(
      `ALTER TABLE "stay_memories" ADD COLUMN IF NOT EXISTS "has_video" boolean NOT NULL DEFAULT false`,
    );

    // Backfill from the jsonb the app already stores. Runs once, over a small
    // table; the containment operator is exact here because `media` is an array
    // of objects each carrying a literal "type".
    await queryRunner.query(
      `UPDATE "stay_memories" SET "has_video" = true WHERE "media" @> '[{"type":"video"}]'::jsonb`,
    );

    // The feed's exact shape: keyset order on (created_at, id) restricted to the
    // rows a reel can ever be. Partial keeps it small — most memories are photos.
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_stay_memories_reel_feed"
        ON "stay_memories" ("created_at" DESC, "id" DESC)
        WHERE "status" = 'published' AND "has_video" = true
    `);

    // like_count has never been maintained, so whatever is in it is noise.
    // Reset it to agree with the new source of truth (currently zero rows).
    await queryRunner.query(`
      UPDATE "stay_memories" m
         SET "like_count" = COALESCE(
           (SELECT count(*) FROM "memory_likes" l WHERE l."memory_id" = m."id"), 0)
       WHERE m."like_count" <> COALESCE(
           (SELECT count(*) FROM "memory_likes" l WHERE l."memory_id" = m."id"), 0)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_stay_memories_reel_feed"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stay_memories" DROP COLUMN IF EXISTS "has_video"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_memory_likes_user"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "memory_likes"`);
  }
}
