import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The public signup flow doesn't assign a referral_code yet (referral frontend
 * isn't live), so the NOT NULL added by AddReferrals broke new registrations on
 * the deployed (old) backend. Relax it to nullable. The unique index stays —
 * Postgres allows many NULLs under a unique index.
 */
export class MakeReferralCodeNullable1783500000000
  implements MigrationInterface
{
  name = 'MakeReferralCodeNullable1783500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "referral_code" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Backfill any nulls before restoring the constraint so the revert can't
    // fail on existing null rows.
    await queryRunner.query(
      `UPDATE "users"
         SET "referral_code" = UPPER(SUBSTRING(MD5("id"::text || random()::text) FROM 1 FOR 8))
       WHERE "referral_code" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "referral_code" SET NOT NULL`,
    );
  }
}
