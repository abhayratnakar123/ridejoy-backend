import { MigrationInterface, QueryRunner } from 'typeorm';

/** Calendar sync with Airbnb, VRBO, Hipcamp and Google Calendar. Additive. */
export class CalendarSync1791800000000 implements MigrationInterface {
  name = 'CalendarSync1791800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_feeds" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "property_id" uuid NOT NULL,
        "name" varchar(60) NOT NULL,
        "url" varchar(2000) NOT NULL,
        "units" integer,
        "last_synced_at" TIMESTAMP WITH TIME ZONE,
        "last_status" varchar(10),
        "last_error" varchar(300),
        "event_count" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_calendar_feeds" PRIMARY KEY ("id"),
        CONSTRAINT "FK_calendar_feeds_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_calendar_feeds_property" ON "calendar_feeds" ("property_id")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_feed_blocks" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "feed_id" uuid NOT NULL,
        "property_id" uuid NOT NULL,
        "start_date" date NOT NULL,
        "end_date" date NOT NULL,
        CONSTRAINT "PK_calendar_feed_blocks" PRIMARY KEY ("id"),
        CONSTRAINT "FK_calendar_feed_blocks_feed" FOREIGN KEY ("feed_id")
          REFERENCES "calendar_feeds"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_calendar_feed_blocks_lookup" ON "calendar_feed_blocks" ("property_id", "start_date", "end_date")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_calendar_feed_blocks_feed" ON "calendar_feed_blocks" ("feed_id")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "calendar_export_tokens" (
        "property_id" uuid NOT NULL,
        "token" varchar(64) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_calendar_export_tokens" PRIMARY KEY ("property_id"),
        CONSTRAINT "UQ_calendar_export_tokens_token" UNIQUE ("token"),
        CONSTRAINT "FK_calendar_export_tokens_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_export_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_feed_blocks"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "calendar_feeds"`);
  }
}
