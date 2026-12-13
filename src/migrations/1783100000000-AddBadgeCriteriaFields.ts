import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds machine-readable earning metadata to the badges catalog:
 *  - code      stable slug the frontend maps to artwork / the seed upserts on
 *  - audience  traveler | host | both
 *  - criteria  JSONB rule the evaluation engine runs
 */
export class AddBadgeCriteriaFields1783100000000 implements MigrationInterface {
  name = 'AddBadgeCriteriaFields1783100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "badges" ADD COLUMN IF NOT EXISTS "code" character varying(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "badges" ADD COLUMN IF NOT EXISTS "audience" character varying(16) NOT NULL DEFAULT 'traveler'`,
    );
    await queryRunner.query(
      `ALTER TABLE "badges" ADD COLUMN IF NOT EXISTS "criteria" jsonb`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_badges_code" ON "badges" ("code")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "public"."UQ_badges_code"`);
    await queryRunner.query(
      `ALTER TABLE "badges" DROP COLUMN IF EXISTS "criteria"`,
    );
    await queryRunner.query(
      `ALTER TABLE "badges" DROP COLUMN IF EXISTS "audience"`,
    );
    await queryRunner.query(
      `ALTER TABLE "badges" DROP COLUMN IF EXISTS "code"`,
    );
  }
}
