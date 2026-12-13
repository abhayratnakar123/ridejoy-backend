import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkWebcams1700000000008 implements MigrationInterface {
  name = 'CreateParkWebcams1700000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_webcams" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "nps_id" character varying(64) NOT NULL, "title" text NOT NULL, "description" text, "image_url" text, "stream_url" text, "is_streaming" boolean NOT NULL DEFAULT false, "status" character varying(32) NOT NULL DEFAULT 'Active', "is_active" boolean NOT NULL DEFAULT true, "nps_raw" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_park_webcams" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_park_webcams_nps_id" ON "park_webcams" ("nps_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_park_webcams_park_id" ON "park_webcams" ("park_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "park_webcams" ADD CONSTRAINT "FK_park_webcams_park_id" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_webcams" DROP CONSTRAINT "FK_park_webcams_park_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_park_webcams_park_id"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_park_webcams_nps_id"`);
    await queryRunner.query(`DROP TABLE "park_webcams"`);
  }
}
