import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Moves the mobile version gate out of `config/app-version.json` and into the
 * database, so `GET /api/v1/app-version` is served from Postgres.
 *
 * Seeded with exactly the values the JSON file held at the time of the move, so
 * the endpoint returns an identical payload before and after this runs.
 *
 * The seed uses ON CONFLICT DO NOTHING: on any environment where the rows
 * already exist, a re-run must never stomp a version ops has since bumped back
 * down to 1.0.0.
 */
export class CreateAppVersions1784300000000 implements MigrationInterface {
  name = 'CreateAppVersions1784300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "app_versions" (
        "platform" character varying(16) NOT NULL,
        "latest_version" character varying(32) NOT NULL,
        "update_required" boolean NOT NULL DEFAULT false,
        "store_url" text,
        "release_notes" text,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_app_versions_platform" PRIMARY KEY ("platform")
      )
    `);

    await queryRunner.query(
      `INSERT INTO "app_versions"
         ("platform", "latest_version", "update_required", "store_url", "release_notes")
       VALUES
         ($1, $2, $3, $4, $5),
         ($6, $7, $8, $9, $10)
       ON CONFLICT ("platform") DO NOTHING`,
      [
        'android',
        '1.0.0',
        false,
        'https://play.google.com/store/apps/details?id=com.app.ridejoy&hl=en_IN',
        null,
        'ios',
        '1.0.0',
        false,
        'https://apps.apple.com/app/ridejoy/id0000000000',
        null,
      ],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "app_versions"`);
  }
}
