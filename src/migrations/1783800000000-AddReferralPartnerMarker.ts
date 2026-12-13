import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Marks which users are actually referral partners.
 *
 * AddReferrals1783400000000 backfilled `users.referral_code` for every row that
 * existed at the time, so "has a code" says nothing about intent — it's true of
 * essentially the whole user table. The admin partners list needs to show users
 * the import deliberately made referrers (an imported ambassador who already had
 * an account gets their code attached to the user row instead of a
 * referral_partners row), and those two groups were indistinguishable.
 *
 * Backfill: any user who has already referred someone is treated as a partner.
 * There's no record of who was imported before this column existed, and an
 * actual referral edge is the strongest evidence available. Anyone missed is
 * recovered by re-running the import — it's idempotent and now stamps this
 * column.
 */
export class AddReferralPartnerMarker1783800000000 implements MigrationInterface {
  name = 'AddReferralPartnerMarker1783800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN "referral_partner_since" TIMESTAMP`,
    );

    await queryRunner.query(
      `UPDATE "users" u
          SET "referral_partner_since" = COALESCE(
                (SELECT MIN(r."created_at") FROM "referrals" r
                  WHERE r."referrer_user_id" = u."id"),
                now()
              )
        WHERE EXISTS (
                SELECT 1 FROM "referrals" r WHERE r."referrer_user_id" = u."id"
              )`,
    );

    await queryRunner.query(
      `CREATE INDEX "IDX_users_referral_partner_since"
         ON "users" ("referral_partner_since")
         WHERE "referral_partner_since" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_users_referral_partner_since"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "referral_partner_since"`,
    );
  }
}
