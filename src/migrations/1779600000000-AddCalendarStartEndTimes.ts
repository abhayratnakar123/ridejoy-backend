import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCalendarStartEndTimes1779600000000 implements MigrationInterface {
  name = 'AddCalendarStartEndTimes1779600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "property_calendars" ADD "start_time" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_calendars" ADD "end_time" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "property_calendars" DROP COLUMN "end_time"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_calendars" DROP COLUMN "start_time"`,
    );
  }
}
