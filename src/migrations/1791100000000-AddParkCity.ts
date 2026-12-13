import { MigrationInterface, QueryRunner } from 'typeorm';

/** The park's town, entered by admins (by hand or from the parks spreadsheet). */
export class AddParkCity1791100000000 implements MigrationInterface {
  name = 'AddParkCity1791100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "city" varchar(128)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "city"`);
  }
}
