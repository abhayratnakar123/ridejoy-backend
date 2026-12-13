import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInsuranceCompanyFields1782200000000
  implements MigrationInterface
{
  name = 'AddInsuranceCompanyFields1782200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD "insurance_company" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD "insurance_policy_number" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP COLUMN "insurance_policy_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP COLUMN "insurance_company"`,
    );
  }
}
