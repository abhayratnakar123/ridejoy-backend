// ridejoy-backend/migrations/1700000000000-EnablePostgis.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnablePostgis1700000000000 implements MigrationInterface {
  public async up(qr: QueryRunner): Promise<void> {
    await qr.query(`CREATE EXTENSION IF NOT EXISTS postgis;`);
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(`DROP EXTENSION IF EXISTS postgis;`);
  }
}
