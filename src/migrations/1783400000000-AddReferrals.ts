import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReferrals1783400000000 implements MigrationInterface {
  name = 'AddReferrals1783400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Every app user gets their own shareable referral code.
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN "referral_code" character varying(16)`,
    );
    await queryRunner.query(
      `UPDATE "users"
         SET "referral_code" = UPPER(SUBSTRING(MD5("id"::text || random()::text) FROM 1 FOR 8))
       WHERE "referral_code" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "referral_code" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_referral_code" ON "users" ("referral_code")`,
    );

    // 2. Imported ambassadors ("referral partners") who aren't app users.
    await queryRunner.query(
      `CREATE TABLE "referral_partners" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(120) NOT NULL,
        "email" character varying(255) NOT NULL,
        "referral_code" character varying(16) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_referral_partners" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_referral_partners_email" UNIQUE ("email"),
        CONSTRAINT "UQ_referral_partners_code" UNIQUE ("referral_code")
      )`,
    );

    // 3. Referral edges. The referrer is either an app user or a partner —
    //    exactly one of the two columns is set (enforced by the check).
    await queryRunner.query(
      `CREATE TABLE "referrals" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "referrer_user_id" uuid,
        "referrer_partner_id" uuid,
        "referred_user_id" uuid NOT NULL,
        "code_used" character varying(16) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_referrals" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_referrals_referred_user" UNIQUE ("referred_user_id"),
        CONSTRAINT "CHK_referrals_one_referrer" CHECK (
          (CASE WHEN "referrer_user_id" IS NOT NULL THEN 1 ELSE 0 END) +
          (CASE WHEN "referrer_partner_id" IS NOT NULL THEN 1 ELSE 0 END) = 1
        ),
        CONSTRAINT "FK_referrals_referrer_user" FOREIGN KEY ("referrer_user_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_referrals_referrer_partner" FOREIGN KEY ("referrer_partner_id")
          REFERENCES "referral_partners"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_referrals_referred_user" FOREIGN KEY ("referred_user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_referrals_referrer_user" ON "referrals" ("referrer_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_referrals_referrer_partner" ON "referrals" ("referrer_partner_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_referrals_referrer_partner"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_referrals_referrer_user"`);
    await queryRunner.query(`DROP TABLE "referrals"`);
    await queryRunner.query(`DROP TABLE "referral_partners"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_users_referral_code"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "referral_code"`);
  }
}
