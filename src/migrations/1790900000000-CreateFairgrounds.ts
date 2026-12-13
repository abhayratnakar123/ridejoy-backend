import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US fairgrounds — the county and state grounds that host horse shows.
 *
 * Their own tables rather than a kind of park: a fairground is a venue (arenas,
 * a show calendar, a booking office), not a trail destination. Rows arrive three
 * ways — typed in by an admin, imported from OpenStreetMap, or seeded from the
 * state-fairs list — and none is shown to travelers until an admin publishes it.
 */
export class CreateFairgrounds1790900000000 implements MigrationInterface {
  name = 'CreateFairgrounds1790900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fairgrounds" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "slug" varchar(64) NOT NULL,
        "name" varchar(256) NOT NULL,
        "description" text,
        "street_address" varchar(512),
        "city" varchar(128),
        "county" varchar(128),
        "state" char(2) NOT NULL,
        "zip" varchar(10),
        "location" geography(Point, 4326),
        "website_url" text,
        "phone" varchar(64),
        "email" varchar(256),
        "booking_url" text,
        "booking_contact" varchar(256),
        "office_hours" text,
        "source" varchar(16) NOT NULL DEFAULT 'manual',
        "is_state_fair" boolean NOT NULL DEFAULT false,
        "osm_id" varchar(32),
        "osm_raw" jsonb,
        "manually_edited" boolean NOT NULL DEFAULT false,
        "published" boolean NOT NULL DEFAULT false,
        "archived_at" timestamptz,
        "archived_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_fairgrounds_source" CHECK ("source" IN ('manual', 'osm', 'state_fair'))
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_fairgrounds_slug" ON "fairgrounds" ("slug")`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_fairgrounds_osm_id" ON "fairgrounds" ("osm_id") WHERE "osm_id" IS NOT NULL`,
    );
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_fairgrounds_location" ON "fairgrounds" USING GIST ("location")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_fairgrounds_state" ON "fairgrounds" ("state")`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_fairgrounds_published" ON "fairgrounds" ("published") WHERE "archived_at" IS NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fairground_photos" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "fairground_id" uuid NOT NULL REFERENCES "fairgrounds"("id") ON DELETE CASCADE,
        "url" text NOT NULL,
        "credit" varchar(512),
        "caption" text,
        "alt_text" varchar(512),
        "sort_order" int NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_fairground_photos_order" ON "fairground_photos" ("fairground_id", "sort_order")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fairground_arenas" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "fairground_id" uuid NOT NULL REFERENCES "fairgrounds"("id") ON DELETE CASCADE,
        "name" varchar(256) NOT NULL,
        "kind" varchar(16) NOT NULL DEFAULT 'outdoor',
        "length_ft" int,
        "width_ft" int,
        "footing" varchar(128),
        "lighted" boolean NOT NULL DEFAULT false,
        "seating" int,
        "notes" text,
        "sort_order" int NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_fairground_arenas_kind" CHECK ("kind" IN ('indoor', 'outdoor', 'covered'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_fairground_arenas_fg" ON "fairground_arenas" ("fairground_id", "sort_order")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "fairground_events" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "fairground_id" uuid NOT NULL REFERENCES "fairgrounds"("id") ON DELETE CASCADE,
        "name" varchar(256) NOT NULL,
        "starts_on" date NOT NULL,
        "ends_on" date NOT NULL,
        "discipline" varchar(128),
        "description" text,
        "url" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_fairground_events_dates" CHECK ("ends_on" >= "starts_on")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_fairground_events_fg_dates" ON "fairground_events" ("fairground_id", "ends_on")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "fairground_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "fairground_arenas"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "fairground_photos"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "fairgrounds"`);
  }
}
