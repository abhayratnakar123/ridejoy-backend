import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `users.messaging_available` + `users.messaging_availability_date` — the host's
 * "available to message today" switch, surfaced on the host profile and next to
 * the other party in chat.
 *
 * Two columns rather than one because the flag is dated: it applies to the day
 * the host set it for and lapses on its own afterwards, so switching yourself
 * off for an afternoon can't leave you invisible for a month. `true` + NULL
 * date is the default and reads as "available" — see
 * `src/utils/messaging-availability.util.ts` for the single resolution rule all
 * three surfaces share.
 *
 * NOT NULL DEFAULT true means every existing user starts out available, which
 * matches how the product behaved before this setting existed.
 */
export class AddMessagingAvailability1784800000000 implements MigrationInterface {
  name = 'AddMessagingAvailability1784800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "messaging_available" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "messaging_availability_date" date`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "messaging_availability_date"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN IF EXISTS "messaging_available"`,
    );
  }
}
