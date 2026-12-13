import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkTrails1700000000009 implements MigrationInterface {
  public async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "park_trails" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "park_id" uuid NOT NULL,
        "osm_id" character varying(64),
        "irma_source" character varying(64),
        "name" character varying(256),
        "geometry" geography(LineString,4326),
        "surface" character varying(64),
        "difficulty" character varying(32),
        "length_meters" integer NOT NULL DEFAULT 0,
        "horse_friendly" boolean NOT NULL DEFAULT false,
        "bicycle_allowed" boolean NOT NULL DEFAULT false,
        "foot_allowed" boolean NOT NULL DEFAULT true,
        "is_active" boolean NOT NULL DEFAULT true,
        "osm_raw" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_park_trails" PRIMARY KEY ("id"),
        CONSTRAINT "FK_park_trails_park_id" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE
      );
    `);
    await qr.query(
      `CREATE UNIQUE INDEX "IDX_park_trails_osm_id" ON "park_trails" ("osm_id") WHERE "osm_id" IS NOT NULL;`,
    );
    await qr.query(
      `CREATE INDEX "IDX_park_trails_park_id" ON "park_trails" ("park_id");`,
    );
    await qr.query(
      `CREATE INDEX "idx_park_trails_geometry" ON "park_trails" USING GIST ("geometry");`,
    );
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP INDEX IF EXISTS "idx_park_trails_geometry";`);
    await qr.query(`DROP INDEX IF EXISTS "IDX_park_trails_park_id";`);
    await qr.query(`DROP INDEX IF EXISTS "IDX_park_trails_osm_id";`);
    await qr.query(`DROP TABLE IF EXISTS "park_trails";`);
  }
}
