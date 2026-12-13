import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMessaging1783600000000 implements MigrationInterface {
  name = 'CreateMessaging1783600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."conversations_status_enum" AS ENUM('active', 'archived', 'blocked')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."messages_sender_side_enum" AS ENUM('traveler', 'host', 'system')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."messages_type_enum" AS ENUM('text', 'image', 'system')`,
    );

    // 1. Threads. Traveler and host are fixed columns (threads are always 1:1);
    //    co-hosts are resolved through "co_hosts" at request time, so a message
    //    sender may be a user id that appears in neither column here.
    await queryRunner.query(
      `CREATE TABLE "conversations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "traveler_id" uuid NOT NULL,
        "host_id" uuid NOT NULL,
        "property_id" uuid,
        "booking_id" uuid,
        "status" "public"."conversations_status_enum" NOT NULL DEFAULT 'active',
        "blocked_by_user_id" uuid,
        "last_message_at" TIMESTAMP,
        "last_message_preview" character varying(160),
        "last_sender_id" uuid,
        "traveler_unread_count" integer NOT NULL DEFAULT 0,
        "host_unread_count" integer NOT NULL DEFAULT 0,
        "traveler_last_read_at" TIMESTAMP,
        "host_last_read_at" TIMESTAMP,
        "traveler_archived" boolean NOT NULL DEFAULT false,
        "host_archived" boolean NOT NULL DEFAULT false,
        "traveler_muted" boolean NOT NULL DEFAULT false,
        "host_muted" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_conversations" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_conversations_distinct_parties" CHECK ("traveler_id" <> "host_id"),
        CONSTRAINT "FK_conversations_traveler" FOREIGN KEY ("traveler_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_conversations_host" FOREIGN KEY ("host_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_conversations_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_conversations_booking" FOREIGN KEY ("booking_id")
          REFERENCES "bookings"("id") ON DELETE SET NULL
      )`,
    );

    // One thread per (traveler, host, property). Postgres treats NULLs as
    // distinct in a UNIQUE index, so the property-less case gets its own partial
    // unique index — without it a traveler could accumulate duplicate general
    // threads with the same host.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_conversations_traveler_host_property"
        ON "conversations" ("traveler_id", "host_id", "property_id")
        WHERE "property_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_conversations_traveler_host_no_property"
        ON "conversations" ("traveler_id", "host_id")
        WHERE "property_id" IS NULL`,
    );

    // Inbox reads are "my threads, newest first" — these two cover both roles.
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_traveler_recent"
        ON "conversations" ("traveler_id", "last_message_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_host_recent"
        ON "conversations" ("host_id", "last_message_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_conversations_booking" ON "conversations" ("booking_id")`,
    );

    // 2. Messages.
    await queryRunner.query(
      `CREATE TABLE "messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "conversation_id" uuid NOT NULL,
        "sender_id" uuid,
        "sender_side" "public"."messages_sender_side_enum" NOT NULL,
        "type" "public"."messages_type_enum" NOT NULL DEFAULT 'text',
        "body" text,
        "attachment_url" character varying(1000),
        "client_message_id" character varying(64),
        "deleted_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_messages" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_messages_has_content" CHECK (
          "body" IS NOT NULL OR "attachment_url" IS NOT NULL
        ),
        CONSTRAINT "FK_messages_conversation" FOREIGN KEY ("conversation_id")
          REFERENCES "conversations"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_messages_sender" FOREIGN KEY ("sender_id")
          REFERENCES "users"("id") ON DELETE SET NULL
      )`,
    );

    // Cursor pagination walks this index backwards; it is the only read path.
    await queryRunner.query(
      `CREATE INDEX "IDX_messages_conversation_created"
        ON "messages" ("conversation_id", "created_at" DESC)`,
    );

    // Idempotency for client retries. Partial so the many system messages
    // (which carry no client id) do not collide on NULL.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_messages_conversation_client_id"
        ON "messages" ("conversation_id", "client_message_id")
        WHERE "client_message_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."uq_messages_conversation_client_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_messages_conversation_created"`,
    );
    await queryRunner.query(`DROP TABLE "messages"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_conversations_booking"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_conversations_host_recent"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_conversations_traveler_recent"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_conversations_traveler_host_no_property"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_conversations_traveler_host_property"`,
    );
    await queryRunner.query(`DROP TABLE "conversations"`);
    await queryRunner.query(`DROP TYPE "public"."messages_type_enum"`);
    await queryRunner.query(`DROP TYPE "public"."messages_sender_side_enum"`);
    await queryRunner.query(`DROP TYPE "public"."conversations_status_enum"`);
  }
}
