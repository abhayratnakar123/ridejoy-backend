import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateContactQueries1778700000000 implements MigrationInterface {
  name = 'CreateContactQueries1778700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."contact_query_status_enum" AS ENUM('open', 'in_progress', 'closed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "contact_queries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "first_name" character varying(100) NOT NULL,
        "last_name" character varying(100) NOT NULL,
        "phone_number" character varying(30) NOT NULL,
        "subject" character varying(255) NOT NULL,
        "message" text NOT NULL,
        "status" "public"."contact_query_status_enum" NOT NULL DEFAULT 'open',
        "admin_notes" text,
        "assigned_to_admin_id" uuid,
        "closed_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_contact_queries" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_contact_queries_status_created" ON "contact_queries" ("status", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "IDX_contact_queries_status_created"`,
    );
    await queryRunner.query(`DROP TABLE "contact_queries"`);
    await queryRunner.query(
      `DROP TYPE "public"."contact_query_status_enum"`,
    );
  }
}
