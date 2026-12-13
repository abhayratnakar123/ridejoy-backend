import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkVisitorCenters1700000000007 implements MigrationInterface {
  name = 'CreateParkVisitorCenters1700000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_visitor_centers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "nps_id" character varying(64) NOT NULL, "name" character varying(256) NOT NULL, "description" text, "url" text, "location" geography(Point,4326), "operating_hours" jsonb, "addresses" jsonb, "directions_info" text, "is_active" boolean NOT NULL DEFAULT true, "nps_raw" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9343e1eeb31c539c9971ce88c59" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d139c0f142a799f83335162f30" ON "park_visitor_centers" ("park_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_24b713d9c6e6f176c0f7e11e0f" ON "park_visitor_centers" ("nps_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_park_visitor_centers_location ON park_visitor_centers USING GIST (location);`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_visitor_centers" ADD CONSTRAINT "FK_d139c0f142a799f83335162f30b" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_visitor_centers" DROP CONSTRAINT "FK_d139c0f142a799f83335162f30b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_park_visitor_centers_location"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_24b713d9c6e6f176c0f7e11e0f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d139c0f142a799f83335162f30"`,
    );
    await queryRunner.query(`DROP TABLE "park_visitor_centers"`);
  }
}
