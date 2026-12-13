import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When an account was permanently deleted. The row itself stays as an empty
 * shell (no name, email, phone, password or documents) so the bookings,
 * reviews and conversations it shares with other people still resolve — they
 * show "Deleted user". Set means the account can never be restored.
 */
export class AddUserErasedAt1791200000000 implements MigrationInterface {
  name = 'AddUserErasedAt1791200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "erased_at" timestamp`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "erased_at"`);
  }
}
