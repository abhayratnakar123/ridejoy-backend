import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkThingsToDo1700000000006 implements MigrationInterface {
  name = 'CreateParkThingsToDo1700000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_things_to_do" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "nps_id" character varying(64) NOT NULL, "title" text NOT NULL, "short_description" text, "long_description" text, "duration" character varying(128), "activities" jsonb, "season_description" text, "accessibility" text, "is_active" boolean NOT NULL DEFAULT true, "nps_raw" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_park_things_to_do" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_park_things_to_do_park_id" ON "park_things_to_do" ("park_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_park_things_to_do_nps_id" ON "park_things_to_do" ("nps_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "park_things_to_do" ADD CONSTRAINT "FK_park_things_to_do_park_id" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_things_to_do" DROP CONSTRAINT "FK_park_things_to_do_park_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_park_things_to_do_nps_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_park_things_to_do_park_id"`,
    );
    await queryRunner.query(`DROP TABLE "park_things_to_do"`);
  }
}
