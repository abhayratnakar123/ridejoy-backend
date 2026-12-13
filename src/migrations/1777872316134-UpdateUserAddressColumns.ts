import { MigrationInterface, QueryRunner } from "typeorm";

export class UpdateUserAddressColumns1777872316134 implements MigrationInterface {
    name = 'UpdateUserAddressColumns1777872316134'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "address_state"`);
        await queryRunner.query(`ALTER TABLE "users" ADD "address_state" character varying(100)`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "address_zipcode"`);
        await queryRunner.query(`ALTER TABLE "users" ADD "address_zipcode" character varying(20)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "address_zipcode"`);
        await queryRunner.query(`ALTER TABLE "users" ADD "address_zipcode" character varying(10)`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "address_state"`);
        await queryRunner.query(`ALTER TABLE "users" ADD "address_state" character varying(2)`);
    }

}
