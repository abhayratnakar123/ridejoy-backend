import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingUserColumns1777900500000 implements MigrationInterface {
  name = 'AddMissingUserColumns1777900500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Ensure enum types exist (no-op if already present)
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "public"."host_type_enum" AS ENUM('individual', 'business', 'non_profit');
      EXCEPTION WHEN duplicate_object THEN null;
      END $$
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "public"."stripe_connect_status_enum" AS ENUM('not_started', 'pending', 'enabled', 'disabled', 'restricted');
      EXCEPTION WHEN duplicate_object THEN null;
      END $$
    `);

    // Profile / bio fields
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emergency_contact_name" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emergency_contact_phone" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "about" character varying(500)`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "host_type" "public"."host_type_enum"`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "host_headline" character varying(100)`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "host_about" character varying(1000)`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "host_since" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "traveler_since" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "preferred_name" character varying`);

    // Address fields
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "address_street1" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "address_street2" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "address_city" character varying`);

    // ID document fields
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_document_front_key" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_document_back_key" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_document_front_url" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_document_back_url" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_documents_uploaded_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_number" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "id_type" character varying`);

    // Legal / consent fields
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "terms_accepted_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "terms_version" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "privacy_accepted_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "privacy_version" character varying`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "background_check_consented_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "host_profile_completed_at" TIMESTAMP`);

    // Stripe Connect
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "stripe_connect_status" "public"."stripe_connect_status_enum" NOT NULL DEFAULT 'not_started'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "stripe_connect_completed_at" TIMESTAMP`);

    // Suspension
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspended" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspended_reason" character varying`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "suspended_reason"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "suspended"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "stripe_connect_completed_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "stripe_connect_status"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "host_profile_completed_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "background_check_consented_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "privacy_version"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "privacy_accepted_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "terms_version"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "terms_accepted_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_type"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_number"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_documents_uploaded_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_document_back_url"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_document_front_url"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_document_back_key"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "id_document_front_key"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "address_city"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "address_street2"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "address_street1"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "preferred_name"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "traveler_since"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "host_since"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "host_about"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "host_headline"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "host_type"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "about"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "emergency_contact_phone"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "emergency_contact_name"`);
  }
}
