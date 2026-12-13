import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Turns contact queries into trackable support tickets.
 *
 * - `status` moves to a new enum with `waiting_on_user` and `resolved`. The old
 *   enum is rebuilt rather than extended: `ALTER TYPE ... ADD VALUE` can't be
 *   used inside the transaction TypeORM wraps each migration in.
 * - `ticket_number` (`RJ-001001`, …) comes from a sequence default, so numbers
 *   are assigned atomically on insert. Existing tickets are numbered in the
 *   order they arrived.
 * - Existing tickets are linked to an account where the phone number matches
 *   a user (`users.phone` is unique), so admins see who sent them.
 * - `contact_query_events` holds each ticket's timeline. Existing tickets get
 *   their opening event, their close, and their `admin_notes` as an internal
 *   note — after which `admin_notes` is dropped.
 */
export class AddSupportTickets1785800000000 implements MigrationInterface {
  name = 'AddSupportTickets1785800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."contact_ticket_status_enum" AS ENUM('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed')`,
    );
    await queryRunner.query(
      `ALTER TABLE "contact_queries" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "contact_queries" ALTER COLUMN "status" TYPE "public"."contact_ticket_status_enum" USING "status"::text::"public"."contact_ticket_status_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contact_queries" ALTER COLUMN "status" SET DEFAULT 'open'`,
    );
    await queryRunner.query(`DROP TYPE "public"."contact_query_status_enum"`);

    await queryRunner.query(`
      ALTER TABLE "contact_queries"
        ADD COLUMN "ticket_number" character varying(20),
        ADD COLUMN "user_id" uuid,
        ADD COLUMN "email" character varying(255),
        ADD COLUMN "category" character varying(30) NOT NULL DEFAULT 'general',
        ADD COLUMN "priority" character varying(10) NOT NULL DEFAULT 'normal',
        ADD COLUMN "first_response_at" TIMESTAMP,
        ADD COLUMN "resolved_at" TIMESTAMP,
        ADD COLUMN "last_activity_at" TIMESTAMP NOT NULL DEFAULT now()
    `);
    await queryRunner.query(
      `UPDATE "contact_queries" SET "last_activity_at" = "updated_at"`,
    );

    // Ticket numbers: existing rows first, in arrival order, then the sequence
    // continues from there.
    await queryRunner.query(
      `CREATE SEQUENCE "contact_ticket_number_seq" START WITH 1001`,
    );
    await queryRunner.query(`
      WITH numbered AS (
        SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS rn
        FROM "contact_queries"
      )
      UPDATE "contact_queries" c
      SET "ticket_number" = 'RJ-' || lpad((1000 + n.rn)::text, 6, '0')
      FROM numbered n
      WHERE n."id" = c."id"
    `);
    await queryRunner.query(
      `SELECT setval('contact_ticket_number_seq', 1000 + count(*), true) FROM "contact_queries"`,
    );
    await queryRunner.query(`
      ALTER TABLE "contact_queries"
        ALTER COLUMN "ticket_number" SET DEFAULT ('RJ-' || lpad(nextval('contact_ticket_number_seq')::text, 6, '0')),
        ALTER COLUMN "ticket_number" SET NOT NULL
    `);
    await queryRunner.query(
      `ALTER SEQUENCE "contact_ticket_number_seq" OWNED BY "contact_queries"."ticket_number"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_contact_queries_ticket_number" ON "contact_queries" ("ticket_number")`,
    );

    // Link past tickets to the account with the same phone number.
    await queryRunner.query(`
      UPDATE "contact_queries" c
      SET "user_id" = u."id", "email" = u."email"
      FROM "users" u
      WHERE c."user_id" IS NULL
        AND u."phone" = c."phone_number"
        AND u."deleted_at" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "contact_queries"
        ADD CONSTRAINT "FK_contact_queries_user"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      UPDATE "contact_queries" c
      SET "assigned_to_admin_id" = NULL
      WHERE c."assigned_to_admin_id" IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = c."assigned_to_admin_id")
    `);
    await queryRunner.query(`
      ALTER TABLE "contact_queries"
        ADD CONSTRAINT "FK_contact_queries_assigned_admin"
        FOREIGN KEY ("assigned_to_admin_id") REFERENCES "users"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_contact_queries_status_last_activity" ON "contact_queries" ("status", "last_activity_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_contact_queries_user" ON "contact_queries" ("user_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "contact_query_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "query_id" uuid NOT NULL,
        "type" character varying(30) NOT NULL,
        "visibility" character varying(10) NOT NULL DEFAULT 'public',
        "author_type" character varying(10) NOT NULL,
        "author_user_id" uuid,
        "body" text,
        "from_value" character varying(40),
        "to_value" character varying(40),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_contact_query_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_contact_query_events_query" FOREIGN KEY ("query_id")
          REFERENCES "contact_queries"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_contact_query_events_author" FOREIGN KEY ("author_user_id")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_contact_query_events_query_created" ON "contact_query_events" ("query_id", "created_at")`,
    );

    // Timeline history for tickets that predate it.
    await queryRunner.query(`
      INSERT INTO "contact_query_events" ("query_id", "type", "visibility", "author_type", "author_user_id", "created_at")
      SELECT "id", 'created', 'public', 'user', "user_id", "created_at"
      FROM "contact_queries"
    `);
    await queryRunner.query(`
      INSERT INTO "contact_query_events" ("query_id", "type", "visibility", "author_type", "author_user_id", "body", "created_at")
      SELECT "id", 'note', 'internal', 'admin', "assigned_to_admin_id", "admin_notes", "updated_at"
      FROM "contact_queries"
      WHERE "admin_notes" IS NOT NULL AND btrim("admin_notes") <> ''
    `);
    await queryRunner.query(`
      INSERT INTO "contact_query_events" ("query_id", "type", "visibility", "author_type", "author_user_id", "from_value", "to_value", "created_at")
      SELECT "id", 'status_changed', 'public', 'admin', "assigned_to_admin_id", 'open', 'closed', "closed_at"
      FROM "contact_queries"
      WHERE "status" = 'closed' AND "closed_at" IS NOT NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "contact_queries" DROP COLUMN "admin_notes"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contact_queries" ADD COLUMN "admin_notes" text`,
    );
    await queryRunner.query(`
      UPDATE "contact_queries" c
      SET "admin_notes" = (
        SELECT e."body" FROM "contact_query_events" e
        WHERE e."query_id" = c."id" AND e."type" = 'note'
        ORDER BY e."created_at" DESC
        LIMIT 1
      )
    `);
    await queryRunner.query(`DROP TABLE "contact_query_events"`);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_contact_queries_user"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_contact_queries_status_last_activity"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contact_queries" DROP CONSTRAINT "FK_contact_queries_assigned_admin"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contact_queries" DROP CONSTRAINT "FK_contact_queries_user"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_contact_queries_ticket_number"`,
    );
    // Dropping the column also drops the sequence it owns.
    await queryRunner.query(`
      ALTER TABLE "contact_queries"
        DROP COLUMN "ticket_number",
        DROP COLUMN "user_id",
        DROP COLUMN "email",
        DROP COLUMN "category",
        DROP COLUMN "priority",
        DROP COLUMN "first_response_at",
        DROP COLUMN "resolved_at",
        DROP COLUMN "last_activity_at"
    `);

    await queryRunner.query(
      `CREATE TYPE "public"."contact_query_status_enum" AS ENUM('open', 'in_progress', 'closed')`,
    );
    await queryRunner.query(
      `ALTER TABLE "contact_queries" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await queryRunner.query(`
      ALTER TABLE "contact_queries" ALTER COLUMN "status" TYPE "public"."contact_query_status_enum"
      USING (CASE "status"::text
        WHEN 'waiting_on_user' THEN 'in_progress'
        WHEN 'resolved' THEN 'closed'
        ELSE "status"::text
      END)::"public"."contact_query_status_enum"
    `);
    await queryRunner.query(
      `ALTER TABLE "contact_queries" ALTER COLUMN "status" SET DEFAULT 'open'`,
    );
    await queryRunner.query(`DROP TYPE "public"."contact_ticket_status_enum"`);
  }
}
