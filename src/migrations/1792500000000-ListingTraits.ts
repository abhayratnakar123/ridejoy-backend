import { MigrationInterface, QueryRunner } from 'typeorm';

/** What each listing offers, read by Claude, for search ranking. */
export class ListingTraits1792500000000 implements MigrationInterface {
  name = 'ListingTraits1792500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE properties ADD COLUMN IF NOT EXISTS ai_traits jsonb`,
    );
    await q.query(
      `ALTER TABLE properties ADD COLUMN IF NOT EXISTS ai_traits_hash varchar(40)`,
    );
    await q.query(
      `ALTER TABLE properties ADD COLUMN IF NOT EXISTS ai_traits_at timestamptz`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE properties DROP COLUMN IF EXISTS ai_traits_at`);
    await q.query(
      `ALTER TABLE properties DROP COLUMN IF EXISTS ai_traits_hash`,
    );
    await q.query(`ALTER TABLE properties DROP COLUMN IF EXISTS ai_traits`);
  }
}
