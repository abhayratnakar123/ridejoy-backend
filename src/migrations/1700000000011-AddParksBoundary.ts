import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddParksBoundary1700000000011 implements MigrationInterface {
  public async up(qr: QueryRunner): Promise<void> {
    await qr.query(
      `ALTER TABLE "parks" ADD COLUMN "boundary" geography(MultiPolygon,4326);`,
    );
    await qr.query(
      `CREATE INDEX "idx_parks_boundary" ON "parks" USING GIST ("boundary");`,
    );
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP INDEX IF EXISTS "idx_parks_boundary";`);
    await qr.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "boundary";`);
  }
}
