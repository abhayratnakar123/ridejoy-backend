import { MigrationInterface, QueryRunner } from 'typeorm';

/** One linked calendar can block several listings; a farm-wide calendar link. Additive. */
export class CalendarSyncFarm1791900000000 implements MigrationInterface {
  name = 'CalendarSyncFarm1791900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_feed_targets" (
        "feed_id" uuid NOT NULL,
        "property_id" uuid NOT NULL,
        CONSTRAINT "PK_calendar_feed_targets" PRIMARY KEY ("feed_id", "property_id"),
        CONSTRAINT "FK_calendar_feed_targets_feed" FOREIGN KEY ("feed_id")
          REFERENCES "calendar_feeds"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_calendar_feed_targets_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_calendar_feed_targets_property" ON "calendar_feed_targets" ("property_id")`,
    );
    // Every existing calendar blocks the listing it was added to.
    await queryRunner.query(`
      INSERT INTO "calendar_feed_targets" ("feed_id", "property_id")
      SELECT "id", "property_id" FROM "calendar_feeds"
      ON CONFLICT DO NOTHING
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_farm_tokens" (
        "owner_id" uuid NOT NULL,
        "token" varchar(64) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_calendar_farm_tokens" PRIMARY KEY ("owner_id"),
        CONSTRAINT "UQ_calendar_farm_tokens_token" UNIQUE ("token")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_farm_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_feed_targets"`);
  }
}
