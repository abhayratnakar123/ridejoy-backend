import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddParkStreetAddress1778900000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE parks
        ADD COLUMN IF NOT EXISTS street_address text NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE parks DROP COLUMN IF EXISTS street_address`);
  }
}
