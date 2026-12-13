import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPlatformSettings1781700000000 implements MigrationInterface {
  name = 'AddPlatformSettings1781700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "platform_settings" (
        "id" integer NOT NULL DEFAULT 1,
        "traveler_service_fee_percent" numeric(5,2) NOT NULL DEFAULT 10,
        "host_service_fee_percent" numeric(5,2) NOT NULL DEFAULT 0,
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_platform_settings" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_platform_settings_singleton" CHECK ("id" = 1)
      )
    `);
    // Seed the singleton row. Traveler fee defaults to 10% (matching the prior
    // SERVICE_FEE_PERCENT env default); host fee starts at 0% so payouts are
    // unchanged until an admin sets it.
    await queryRunner.query(
      `INSERT INTO "platform_settings" ("id", "traveler_service_fee_percent", "host_service_fee_percent") VALUES (1, 10, 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "platform_settings"`);
  }
}
