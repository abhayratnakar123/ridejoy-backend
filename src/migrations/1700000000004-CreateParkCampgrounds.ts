import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkCampgrounds1700000000004 implements MigrationInterface {
  name = 'CreateParkCampgrounds1700000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_campgrounds" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "nps_id" character varying(64) NOT NULL, "name" character varying(256) NOT NULL, "description" text, "url" text, "location" geography(Point,4326), "total_sites" integer NOT NULL DEFAULT '0', "horse_sites" integer NOT NULL DEFAULT '0', "group_sites" integer NOT NULL DEFAULT '0', "tent_only_sites" integer NOT NULL DEFAULT '0', "electrical_hookup_sites" integer NOT NULL DEFAULT '0', "rv_only_sites" integer NOT NULL DEFAULT '0', "walk_boat_sites" integer NOT NULL DEFAULT '0', "other_sites" integer NOT NULL DEFAULT '0', "amenities" jsonb, "accessibility" jsonb, "fees" jsonb, "reservation_info" text, "reservation_url" text, "operating_hours" jsonb, "addresses" jsonb, "is_active" boolean NOT NULL DEFAULT true, "nps_raw" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9b607dc185c0e039b5be776390f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5a9de71b3755ff25c2fd86e90b" ON "park_campgrounds" ("park_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_57e4cd36771aa16fd3298653d8" ON "park_campgrounds" ("nps_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_park_campgrounds_location ON park_campgrounds USING GIST (location);`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_campgrounds" ADD CONSTRAINT "FK_5a9de71b3755ff25c2fd86e90bb" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_campgrounds" DROP CONSTRAINT "FK_5a9de71b3755ff25c2fd86e90bb"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_park_campgrounds_location"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_57e4cd36771aa16fd3298653d8"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5a9de71b3755ff25c2fd86e90b"`,
    );
    await queryRunner.query(`DROP TABLE "park_campgrounds"`);
  }
}
