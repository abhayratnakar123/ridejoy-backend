import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateStayMemories1782400000000 implements MigrationInterface {
  name = 'CreateStayMemories1782400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."stay_memories_status_enum" AS ENUM('pending', 'published', 'flagged', 'removed')`,
    );
    await queryRunner.query(`
      CREATE TABLE "stay_memories" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "author_id" uuid NOT NULL,
        "property_id" uuid NOT NULL,
        "booking_id" uuid,
        "caption" text,
        "media" jsonb NOT NULL,
        "status" "public"."stay_memories_status_enum" NOT NULL DEFAULT 'published',
        "like_count" integer NOT NULL DEFAULT 0,
        "flag_reasons" jsonb,
        "admin_notes" text,
        "published_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_stay_memories" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_stay_memories_property_id" ON "stay_memories" ("property_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_stay_memories_author_id" ON "stay_memories" ("author_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_stay_memories_status_created" ON "stay_memories" ("status", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_stay_memories_status_created"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_stay_memories_author_id"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_stay_memories_property_id"`,
    );
    await queryRunner.query(`DROP TABLE "stay_memories"`);
    await queryRunner.query(`DROP TYPE "public"."stay_memories_status_enum"`);
  }
}
