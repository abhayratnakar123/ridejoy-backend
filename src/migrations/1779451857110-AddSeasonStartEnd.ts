import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSeasonStartEnd1779451857110 implements MigrationInterface {
    name = 'AddSeasonStartEnd1779451857110'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "season_start" character varying(5)`);
        await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "season_end" character varying(5)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "season_end"`);
        await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "season_start"`);
    }
}
