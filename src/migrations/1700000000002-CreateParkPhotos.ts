import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkPhotos1700000000002 implements MigrationInterface {
  name = 'CreateParkPhotos1700000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_photos" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "r2_path" text, "nps_source_url" text NOT NULL, "credit" character varying(512), "caption" text, "alt_text" text, "sort_order" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_fadc92afe365b5144f5c39b78c3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_134ae438ae590c95979f2e61da" ON "park_photos" ("park_id", "sort_order") `,
    );
    await queryRunner.query(
      `ALTER TABLE "park_photos" ADD CONSTRAINT "FK_6716cc2897f244b6e43ee4abae1" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_photos" DROP CONSTRAINT "FK_6716cc2897f244b6e43ee4abae1"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_134ae438ae590c95979f2e61da"`,
    );
    await queryRunner.query(`DROP TABLE "park_photos"`);
  }
}
