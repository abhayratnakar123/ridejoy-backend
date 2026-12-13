import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePayouts1780700000000 implements MigrationInterface {
  name = 'CreatePayouts1780700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create payout_status_enum
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "payout_status_enum" AS ENUM ('pending', 'paid', 'failed');
      EXCEPTION WHEN duplicate_object THEN null; END $$
    `);

    // 2. Create payouts table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payouts" (
        "id"                  uuid              NOT NULL DEFAULT uuid_generate_v4(),
        "host_id"             uuid              NOT NULL,
        "amount_cents"        integer           NOT NULL,
        "currency"            varchar(8)        NOT NULL DEFAULT 'usd',
        "status"              "payout_status_enum" NOT NULL DEFAULT 'pending',
        "stripe_transfer_id"  varchar           NULL,
        "failure_reason"      text              NULL,
        "requested_at"        TIMESTAMP         NOT NULL DEFAULT now(),
        "processed_at"        TIMESTAMP         NULL,
        CONSTRAINT "PK_payouts" PRIMARY KEY ("id")
      )
    `);

    // 3. Indexes
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_payouts_host_id" ON "payouts" ("host_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_payouts_status"  ON "payouts" ("status")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_payouts_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_payouts_host_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "payouts"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "payout_status_enum"`);
  }
}
