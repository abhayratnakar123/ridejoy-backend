import { MigrationInterface, QueryRunner } from 'typeorm';

/** Safety hearts: the rider's private LGBTQ+ answer and the two review questions. */
export class SafetyHearts1792400000000 implements MigrationInterface {
  name = 'SafetyHearts1792400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE traveler_profiles ADD COLUMN IF NOT EXISTS identifies_lgbtq varchar(16)`,
    );
    await q.query(
      `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS women_felt_safe boolean`,
    );
    await q.query(
      `ALTER TABLE reviews ADD COLUMN IF NOT EXISTS lgbtq_affirming boolean`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE reviews DROP COLUMN IF EXISTS lgbtq_affirming`);
    await q.query(`ALTER TABLE reviews DROP COLUMN IF EXISTS women_felt_safe`);
    await q.query(
      `ALTER TABLE traveler_profiles DROP COLUMN IF EXISTS identifies_lgbtq`,
    );
  }
}
