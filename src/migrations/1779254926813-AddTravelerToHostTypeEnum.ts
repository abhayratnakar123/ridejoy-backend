import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTravelerToHostTypeEnum1779254926813 implements MigrationInterface {
  name = 'AddTravelerToHostTypeEnum1779254926813';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."host_type_enum" ADD VALUE IF NOT EXISTS 'traveler'`);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Postgres does not support removing enum values; down is a no-op
  }
}
