import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEarlyAccessSignups1783300000000 implements MigrationInterface {
  name = 'CreateEarlyAccessSignups1783300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."early_access_intent_enum" AS ENUM('traveler', 'host', 'both')`,
    );
    await queryRunner.query(
      `CREATE TABLE "early_access_signups" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(80) NOT NULL,
        "email" character varying(255) NOT NULL,
        "intent" "public"."early_access_intent_enum" NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_early_access_signups" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_early_access_signups_email" UNIQUE ("email")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_early_access_signups_intent_created" ON "early_access_signups" ("intent", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "IDX_early_access_signups_intent_created"`,
    );
    await queryRunner.query(`DROP TABLE "early_access_signups"`);
    await queryRunner.query(`DROP TYPE "public"."early_access_intent_enum"`);
  }
}
