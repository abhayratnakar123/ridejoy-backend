import { MigrationInterface, QueryRunner } from "typeorm";

export class UpdateBusinessHostAddressColumns1777873200000 implements MigrationInterface {
    name = 'UpdateBusinessHostAddressColumns1777873200000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "business_hosts" ALTER COLUMN "business_address_state" TYPE character varying(100)`);
        await queryRunner.query(`ALTER TABLE "business_hosts" ALTER COLUMN "business_address_zipcode" TYPE character varying(20)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "business_hosts" ALTER COLUMN "business_address_zipcode" TYPE character varying(10)`);
        await queryRunner.query(`ALTER TABLE "business_hosts" ALTER COLUMN "business_address_state" TYPE character varying(2)`);
    }
}
