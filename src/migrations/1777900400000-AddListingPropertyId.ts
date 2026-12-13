import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddListingPropertyId1777900400000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE listings
        ADD COLUMN IF NOT EXISTS property_id UUID UNIQUE
          REFERENCES properties(id) ON DELETE CASCADE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE listings DROP COLUMN IF EXISTS property_id
    `);
  }
}
