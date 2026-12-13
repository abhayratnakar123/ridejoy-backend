import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkWaterFeatures1700000000010 implements MigrationInterface {
  public async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      CREATE TABLE "park_water_features" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "park_id" uuid NOT NULL,
        "osm_id" character varying(64) NOT NULL,
        "name" character varying(256),
        "feature_type" character varying(32) NOT NULL,
        "geometry" geography,
        "is_active" boolean NOT NULL DEFAULT true,
        "osm_raw" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_park_water_features" PRIMARY KEY ("id"),
        CONSTRAINT "FK_park_water_features_park_id" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE
      );
    `);
    await qr.query(
      `CREATE UNIQUE INDEX "IDX_park_water_features_osm_id" ON "park_water_features" ("osm_id");`,
    );
    await qr.query(
      `CREATE INDEX "IDX_park_water_features_park_id" ON "park_water_features" ("park_id");`,
    );
    await qr.query(
      `CREATE INDEX "idx_park_water_features_geometry" ON "park_water_features" USING GIST ("geometry");`,
    );
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP INDEX IF EXISTS "idx_park_water_features_geometry";`);
    await qr.query(`DROP INDEX IF EXISTS "IDX_park_water_features_park_id";`);
    await qr.query(`DROP INDEX IF EXISTS "IDX_park_water_features_osm_id";`);
    await qr.query(`DROP TABLE IF EXISTS "park_water_features";`);
  }
}
