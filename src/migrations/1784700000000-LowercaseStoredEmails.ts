import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backfills every stored email to lowercase.
 *
 * Postgres compares `varchar` case-sensitively, so a user who registered as
 * `Krista.Montgomery@Comcast.net` did not match `where: { email }` for the
 * lowercase form they typed later: login returned "invalid credentials", the
 * OTP and password-reset flows found no user and sent nothing, and the referral
 * importer (which already lowercased its side) never matched them. Incoming
 * addresses are now normalised at the DTO edge by `@NormalizeEmail()`; this
 * migration brings the rows written before that into the same shape.
 *
 * `users.email` and `early_access_signups.email` are UNIQUE, so each update is
 * guarded by a NOT EXISTS check against the lowercase form. Prod has no
 * case-variant collisions today (verified before writing this), but a guard
 * costs nothing and stops the migration from aborting a deploy if one appears
 * before it runs. Any row skipped that way keeps its old value and needs a
 * human to decide which account survives.
 *
 * Irreversible by nature: the original capitalisation is not recorded anywhere,
 * so `down()` is a no-op rather than a lie.
 */
export class LowercaseStoredEmails1784700000000 implements MigrationInterface {
  name = 'LowercaseStoredEmails1784700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Unique columns — skip rows whose lowercase form is already taken.
    await queryRunner.query(`
      UPDATE "users" u
      SET "email" = lower(u."email")
      WHERE u."email" IS NOT NULL
        AND u."email" <> lower(u."email")
        AND NOT EXISTS (
          SELECT 1 FROM "users" o
          WHERE o."id" <> u."id" AND o."email" = lower(u."email")
        )
    `);

    await queryRunner.query(`
      UPDATE "early_access_signups" e
      SET "email" = lower(e."email")
      WHERE e."email" IS NOT NULL
        AND e."email" <> lower(e."email")
        AND NOT EXISTS (
          SELECT 1 FROM "early_access_signups" o
          WHERE o."id" <> e."id" AND o."email" = lower(e."email")
        )
    `);

    // Non-unique columns — plain updates.
    await queryRunner.query(
      `UPDATE "otp_codes" SET "email" = lower("email") WHERE "email" IS NOT NULL AND "email" <> lower("email")`,
    );
    await queryRunner.query(
      `UPDATE "co_hosts" SET "invite_email" = lower("invite_email") WHERE "invite_email" IS NOT NULL AND "invite_email" <> lower("invite_email")`,
    );
    await queryRunner.query(
      `UPDATE "referral_partners" SET "email" = lower("email") WHERE "email" IS NOT NULL AND "email" <> lower("email")`,
    );
  }

  public async down(): Promise<void> {
    // No-op: the pre-migration capitalisation is not recoverable.
  }
}
