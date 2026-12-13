import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `properties.season_recurring` — does the season repeat every year?
 *
 * `season_start` / `season_end` are plain dates, so "January to March" meant
 * Jan-Mar of ONE year and the listing went dark for good once that window
 * passed. This flag says to compare month/day only and ignore the year.
 *
 * Defaults to TRUE, which also backfills every existing row. That is deliberate:
 * the host-facing copy for `seasonally_available` has always read "Specify a
 * start and end date for each year (e.g., Summer only)", so hosts who picked a
 * season already believe it recurs. Seasons were never actually enforced before
 * this release either, so there is no prior behaviour to preserve — and
 * defaulting to false would take every listing with a past season dark the
 * moment enforcement ships.
 *
 * A host who wants a genuine one-off season turns the flag off.
 */
export class AddRecurringSeason1785300000000 implements MigrationInterface {
  name = 'AddRecurringSeason1785300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "season_recurring" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "season_recurring"`,
    );
  }
}
