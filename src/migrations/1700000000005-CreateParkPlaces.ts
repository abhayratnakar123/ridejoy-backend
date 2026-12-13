import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkPlaces1700000000005 implements MigrationInterface {
  name = 'CreateParkPlaces1700000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_places" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "nps_id" character varying(64) NOT NULL, "title" text NOT NULL, "body_text" text, "listing_description" text, "location" geography(Point,4326), "amenities" text array NOT NULL DEFAULT '{}', "tags" text array NOT NULL DEFAULT '{}', "is_active" boolean NOT NULL DEFAULT true, "nps_raw" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_f3cdc803f4b124fc8763d66b651" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8e8ab9609e3f3530158b75d8fa" ON "park_places" ("park_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_46d5f5b36ffdfe2a35db17b1a3" ON "park_places" ("nps_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_park_places_location ON park_places USING GIST (location);`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_places" ADD CONSTRAINT "FK_8e8ab9609e3f3530158b75d8fa0" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_places" DROP CONSTRAINT "FK_8e8ab9609e3f3530158b75d8fa0"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_park_places_location"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_46d5f5b36ffdfe2a35db17b1a3"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8e8ab9609e3f3530158b75d8fa"`,
    );
    await queryRunner.query(`DROP TABLE "park_places"`);
  }
}
