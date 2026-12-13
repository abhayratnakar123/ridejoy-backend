import { MigrationInterface, QueryRunner } from "typeorm";

export class AddBusinessHostAdditionalAddress1777900100000 implements MigrationInterface {
  name = 'AddBusinessHostAdditionalAddress1777900100000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_street1" varchar`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_street2" varchar`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_city" varchar`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_state" varchar`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_zipcode" varchar`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_latitude" double precision`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD "additional_address_longitude" double precision`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_longitude"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_latitude"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_zipcode"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_state"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_city"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_street2"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN "additional_address_street1"`);
  }
}
