import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Links a report to the chat message that triggered it.
 *
 * `reports` could only ever point at a user (and optionally a booking), so an
 * admin reviewing "this person sent something inappropriate" had no way to see
 * what was actually said — the queue showed a category and a free-text body and
 * nothing else. Storing the message id lets the admin detail view load the
 * offending message plus a window of surrounding thread for context.
 *
 * Both columns stay nullable: reports raised against a user or a booking rather
 * than a specific message remain valid, and `ON DELETE SET NULL` means a
 * soft-delete-then-hard-delete of a message degrades the report to a user-level
 * one instead of destroying it. `conversation_id` is denormalized off the
 * message so the thread window survives that same deletion.
 */
export class AddReportMessageContext1784000000000
  implements MigrationInterface
{
  name = 'AddReportMessageContext1784000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "reports" ADD COLUMN "message_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" ADD COLUMN "conversation_id" uuid`,
    );

    await queryRunner.query(
      `ALTER TABLE "reports"
         ADD CONSTRAINT "FK_reports_message_id"
         FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports"
         ADD CONSTRAINT "FK_reports_conversation_id"
         FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL`,
    );

    // Backs the "has this message already been reported by this user?" dedupe
    // check on the create path.
    await queryRunner.query(
      `CREATE INDEX "IDX_reports_message_id"
         ON "reports" ("message_id")
         WHERE "message_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_reports_message_id"`);
    await queryRunner.query(
      `ALTER TABLE "reports" DROP CONSTRAINT "FK_reports_conversation_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" DROP CONSTRAINT "FK_reports_message_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" DROP COLUMN "conversation_id"`,
    );
    await queryRunner.query(`ALTER TABLE "reports" DROP COLUMN "message_id"`);
  }
}
