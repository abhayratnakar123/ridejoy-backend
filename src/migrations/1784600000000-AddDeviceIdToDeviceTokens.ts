import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `device_tokens.device_id` — the stable per-device id the mobile app sends with
 * every `POST /devices`.
 *
 * FCM rotates registration tokens, so the token alone cannot identify a handset:
 * without this column each rotation inserted a *new* row and we kept pushing to
 * the dead one until FCM reported it unregistered. Registration now upserts on
 * `(user_id, device_id)`.
 *
 * Nullable for rows written before the app sent it. Postgres treats NULLs as
 * distinct in a unique index, so those legacy rows coexist untouched.
 */
export class AddDeviceIdToDeviceTokens1784600000000 implements MigrationInterface {
  name = 'AddDeviceIdToDeviceTokens1784600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "device_tokens" ADD COLUMN IF NOT EXISTS "device_id" character varying(255)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_device_tokens_user_device" ON "device_tokens" ("user_id", "device_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_device_tokens_user_device"`,
    );
    await queryRunner.query(
      `ALTER TABLE "device_tokens" DROP COLUMN IF EXISTS "device_id"`,
    );
  }
}
