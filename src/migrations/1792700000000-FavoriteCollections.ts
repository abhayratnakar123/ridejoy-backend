import { MigrationInterface, QueryRunner } from 'typeorm';

/** Named groups of favorite stays ("Florida winter", "Bucket list"). */
export class FavoriteCollections1792700000000 implements MigrationInterface {
  name = 'FavoriteCollections1792700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS favorite_collections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name varchar(80) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_favorite_collections_user ON favorite_collections (user_id)`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS favorite_collection_items (
        collection_id uuid NOT NULL REFERENCES favorite_collections(id) ON DELETE CASCADE,
        property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        added_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (collection_id, property_id)
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS favorite_collection_items`);
    await q.query(`DROP TABLE IF EXISTS favorite_collections`);
  }
}
