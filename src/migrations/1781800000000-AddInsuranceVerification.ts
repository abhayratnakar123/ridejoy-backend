import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInsuranceVerification1781800000000 implements MigrationInterface {
  name = 'AddInsuranceVerification1781800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."insurance_verification_status_enum" AS ENUM('pending', 'approved', 'rejected')`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD "insurance_verification_status" "public"."insurance_verification_status_enum" NOT NULL DEFAULT 'pending'`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD "insurance_verified_at" TIMESTAMP`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD "insurance_reviewed_by_admin_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD "insurance_rejection_reason" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP COLUMN "insurance_rejection_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP COLUMN "insurance_reviewed_by_admin_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP COLUMN "insurance_verified_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP COLUMN "insurance_verification_status"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."insurance_verification_status_enum"`,
    );
  }
}
