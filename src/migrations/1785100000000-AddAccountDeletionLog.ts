import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `account_deletion_logs` — an immutable audit trail of deleted accounts.
 *
 * Account deletion is a hard delete, so this table snapshots the user's
 * identity (name, email, phone, roles, host type) plus a sanitized JSON
 * snapshot of their remaining scalar fields at the moment they left. There is
 * deliberately NO foreign key to `users`: the log must outlive the user it
 * describes. Secrets (password hash, Stripe ids, ID document data) are never
 * copied into it.
 */
export class AddAccountDeletionLog1785100000000
  implements MigrationInterface
{
  name = 'AddAccountDeletionLog1785100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "account_deleted_by_enum" AS ENUM ('self', 'admin');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "account_deletion_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "email" character varying,
        "phone" character varying,
        "first_name" character varying,
        "last_name" character varying,
        "host_type" character varying,
        "roles" jsonb,
        "account_created_at" TIMESTAMP,
        "deleted_by" "account_deleted_by_enum" NOT NULL DEFAULT 'self',
        "deleted_by_admin_id" uuid,
        "reason" character varying(1000),
        "snapshot" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_account_deletion_logs" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_account_deletion_logs_user_id" ON "account_deletion_logs" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_account_deletion_logs_email" ON "account_deletion_logs" ("email")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_account_deletion_logs_created_at" ON "account_deletion_logs" ("created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_account_deletion_logs_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_account_deletion_logs_email"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_account_deletion_logs_user_id"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "account_deletion_logs"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "account_deleted_by_enum"`);
  }
}
