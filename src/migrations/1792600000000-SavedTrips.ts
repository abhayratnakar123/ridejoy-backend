import { MigrationInterface, QueryRunner } from 'typeorm';

/** Drives a rider saved from the trip planner, to come back to leg by leg. */
export class SavedTrips1792600000000 implements MigrationInterface {
  name = 'SavedTrips1792600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS saved_trips (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title varchar(200) NOT NULL,
        trip jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_saved_trips_user ON saved_trips (user_id, updated_at DESC)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS saved_trips`);
  }
}
