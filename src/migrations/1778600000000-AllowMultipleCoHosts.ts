import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowMultipleCoHosts1778600000000 implements MigrationInterface {
  name = 'AllowMultipleCoHosts1778600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "co_hosts" DROP CONSTRAINT IF EXISTS "unique_active_cohost_business"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "co_hosts" ADD CONSTRAINT "unique_active_cohost_business" UNIQUE ("business_id", "status")`,
    );
  }
}
