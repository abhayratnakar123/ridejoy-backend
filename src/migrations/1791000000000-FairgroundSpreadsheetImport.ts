import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fairgrounds can now arrive from an admin's spreadsheet upload, and carry the
 * Facebook page most fair boards use instead of a website.
 */
export class FairgroundSpreadsheetImport1791000000000 implements MigrationInterface {
  name = 'FairgroundSpreadsheetImport1791000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "fairgrounds" ADD COLUMN IF NOT EXISTS "facebook_url" text`);
    await queryRunner.query(`ALTER TABLE "fairgrounds" DROP CONSTRAINT IF EXISTS "chk_fairgrounds_source"`);
    await queryRunner.query(
      `ALTER TABLE "fairgrounds" ADD CONSTRAINT "chk_fairgrounds_source" CHECK ("source" IN ('manual', 'osm', 'state_fair', 'spreadsheet'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "fairgrounds" SET "source" = 'manual' WHERE "source" = 'spreadsheet'`);
    await queryRunner.query(`ALTER TABLE "fairgrounds" DROP CONSTRAINT IF EXISTS "chk_fairgrounds_source"`);
    await queryRunner.query(
      `ALTER TABLE "fairgrounds" ADD CONSTRAINT "chk_fairgrounds_source" CHECK ("source" IN ('manual', 'osm', 'state_fair'))`,
    );
    await queryRunner.query(`ALTER TABLE "fairgrounds" DROP COLUMN IF EXISTS "facebook_url"`);
  }
}
