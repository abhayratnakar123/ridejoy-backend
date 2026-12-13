import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddListingFields1777900200000 implements MigrationInterface {
  name = 'AddListingFields1777900200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // New columns on properties table
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "listing_category" varchar`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "listing_sub_type" varchar`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "privacy_mode" varchar`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "parking_type" varchar`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "availability_type" varchar`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "number_of_rigs" integer`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "max_trailer_length" integer`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "number_of_horses" integer`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "number_of_stalls" integer`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "number_of_paddocks" integer`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "checkin_instructions" jsonb`);
    await queryRunner.query(`ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "checkout_instructions" jsonb`);

    // New column on property_media table
    await queryRunner.query(`ALTER TABLE "property_media" ADD COLUMN IF NOT EXISTS "category" varchar`);

    // Indexes for common filter queries
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_properties_listing_category" ON "properties" ("listing_category")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_properties_listing_sub_type" ON "properties" ("listing_sub_type")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_properties_listing_sub_type"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_properties_listing_category"`);

    await queryRunner.query(`ALTER TABLE "property_media" DROP COLUMN IF EXISTS "category"`);

    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "checkout_instructions"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "checkin_instructions"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "number_of_paddocks"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "number_of_stalls"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "number_of_horses"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "max_trailer_length"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "number_of_rigs"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "availability_type"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "parking_type"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "privacy_mode"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "listing_sub_type"`);
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN IF EXISTS "listing_category"`);
  }
}
