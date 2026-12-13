import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Document attachments in chat.
 *
 * `messages_type_enum` gains 'file', and three columns describe it:
 * `file_name` (the bubble label — a Cloudinary URL is unreadable), `file_size`
 * (display only, declared by the sender) and `mime_type` (which bubble the app
 * renders). All nullable: every existing row is a text, image or system
 * message and stays valid untouched.
 *
 * Postgres cannot remove an enum value, so `down` drops the columns only. Any
 * 'file' rows written before a revert would come back through the API as an
 * unlabelled attachment rather than break — the type value itself survives.
 */
export class AddMessageDocumentAttachments1785400000000 implements MigrationInterface {
  name = 'AddMessageDocumentAttachments1785400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."messages_type_enum" ADD VALUE IF NOT EXISTS 'file'`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "file_name" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "file_size" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "mime_type" character varying(120)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "messages" DROP COLUMN IF EXISTS "mime_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" DROP COLUMN IF EXISTS "file_size"`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" DROP COLUMN IF EXISTS "file_name"`,
    );
  }
}
