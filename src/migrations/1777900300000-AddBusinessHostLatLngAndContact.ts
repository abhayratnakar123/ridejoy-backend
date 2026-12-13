import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBusinessHostLatLngAndContact1777900300000 implements MigrationInterface {
  name = 'AddBusinessHostLatLngAndContact1777900300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD IF NOT EXISTS "business_address_latitude" double precision`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD IF NOT EXISTS "business_address_longitude" double precision`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD IF NOT EXISTS "additional_contact_name" character varying`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD IF NOT EXISTS "additional_contact_title" character varying`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD IF NOT EXISTS "additional_contact_email" character varying`);
    await queryRunner.query(`ALTER TABLE "business_hosts" ADD IF NOT EXISTS "additional_contact_phone" character varying`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN IF EXISTS "additional_contact_phone"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN IF EXISTS "additional_contact_email"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN IF EXISTS "additional_contact_title"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN IF EXISTS "additional_contact_name"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN IF EXISTS "business_address_longitude"`);
    await queryRunner.query(`ALTER TABLE "business_hosts" DROP COLUMN IF EXISTS "business_address_latitude"`);
  }
}
