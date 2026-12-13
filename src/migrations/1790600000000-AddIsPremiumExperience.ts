import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Host-set flag marking a listing as a premium experience. Existing rows
 * default to false.
 */
export class AddIsPremiumExperience1790600000000 implements MigrationInterface {
  name = 'AddIsPremiumExperience1790600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "is_premium_experience" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "is_premium_experience"`,
    );
  }
}
