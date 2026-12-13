import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets admins create, edit and archive parks by hand.
 *
 * - `manually_managed` locks a park against the nightly NPS sync, so an
 *   admin's edits are not overwritten at 02:00 UTC.
 * - `archived_at` is the admin "delete": the park is hidden (is_active=false
 *   alongside it) and the sync never revives it.
 * - `nps_id` on alerts and campgrounds becomes nullable so admins can add
 *   rows of their own. The sync's `nps_id NOT IN (...)` deactivation never
 *   matches a NULL, and the existing unique indexes allow many NULLs.
 */
export class AddParkAdminManagement1790800000000 implements MigrationInterface {
  name = 'AddParkAdminManagement1790800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "manually_managed" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "managed_at" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "managed_by" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "archived_at" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "archived_by" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_parks_archived_at" ON "parks" ("archived_at") WHERE "archived_at" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_alerts" ALTER COLUMN "nps_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_campgrounds" ALTER COLUMN "nps_id" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "park_alerts" WHERE "nps_id" IS NULL`);
    await queryRunner.query(
      `DELETE FROM "park_campgrounds" WHERE "nps_id" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_alerts" ALTER COLUMN "nps_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "park_campgrounds" ALTER COLUMN "nps_id" SET NOT NULL`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_parks_archived_at"`);
    await queryRunner.query(
      `ALTER TABLE "parks" DROP COLUMN IF EXISTS "archived_by", DROP COLUMN IF EXISTS "archived_at", DROP COLUMN IF EXISTS "managed_by", DROP COLUMN IF EXISTS "managed_at", DROP COLUMN IF EXISTS "manually_managed"`,
    );
  }
}
