import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParks1700000000001 implements MigrationInterface {
  name = 'CreateParks1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "parks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_code" character varying(16) NOT NULL, "nps_id" character varying(64), "full_name" character varying(256) NOT NULL, "name" character varying(256), "designation" character varying(64), "description" text, "states" text array NOT NULL DEFAULT '{}', "location" geography(Point,4326), "directions_info" text, "directions_url" text, "weather_info" text, "nps_url" text, "operating_hours" jsonb, "contacts" jsonb, "entrance_fees" jsonb, "entrance_passes" jsonb, "addresses" jsonb, "activities" jsonb, "topics" jsonb, "has_horse_activity" boolean NOT NULL DEFAULT false, "has_horse_camping" boolean NOT NULL DEFAULT false, "is_active" boolean NOT NULL DEFAULT true, "nps_raw" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_035f21558c39565edbf33f03210" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_2b54dcedad1add932f6d2a34a9" ON "parks" ("park_code") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_parks_location ON parks USING GIST (location);`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_parks_states ON parks USING GIN (states);`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_parks_states;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_parks_location;`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2b54dcedad1add932f6d2a34a9"`,
    );
    await queryRunner.query(`DROP TABLE "parks"`);
  }
}
