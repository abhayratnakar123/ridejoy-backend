
import { MigrationInterface, QueryRunner } from 'typeorm';

/** Host-written free-text description of the horse space on a listing. */
export class AddHorseSpace1790700000000 implements MigrationInterface {
  name = 'AddHorseSpace1790700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "horse_space" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "horse_space"`,
    );
  }
}
