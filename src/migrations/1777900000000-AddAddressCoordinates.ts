import { MigrationInterface, QueryRunner } from "typeorm";

export class AddAddressCoordinates1777900000000 implements MigrationInterface {
  name = 'AddAddressCoordinates1777900000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "address_latitude" double precision`);
    await queryRunner.query(`ALTER TABLE "users" ADD "address_longitude" double precision`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "address_longitude"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "address_latitude"`);
  }
}
