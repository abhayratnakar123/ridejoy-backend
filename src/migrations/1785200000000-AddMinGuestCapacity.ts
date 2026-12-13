import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `properties.min_guest_capacity` — fewest guests required to book the WHOLE
 * property, same scope as `guest_capacity`. Nullable: null means no minimum,
 * matching every listing that existed before this field.
 */
export class AddMinGuestCapacity1785200000000 implements MigrationInterface {
  name = 'AddMinGuestCapacity1785200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "min_guest_capacity" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "min_guest_capacity"`,
    );
  }
}
