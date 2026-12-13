import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTravelerProfile1779256154211 implements MigrationInterface {
  name = 'CreateTravelerProfile1779256154211';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "traveler_profiles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "preferred_name" character varying,
        "address_street1" character varying,
        "address_street2" character varying,
        "address_city" character varying,
        "address_state" character varying,
        "address_zipcode" character varying,
        "emergency_contacts" jsonb,
        "terms_accepted_at" TIMESTAMP,
        "terms_version" character varying,
        "privacy_accepted_at" TIMESTAMP,
        "privacy_version" character varying,
        "background_check_consented_at" TIMESTAMP,
        "gender" character varying,
        "pronoun_preference" character varying,
        "community_preference" text,
        "accessibility_needs" jsonb,
        "is_professional_rider" boolean,
        "professional_credentials" jsonb,
        "riding_vibe" text[],
        "riding_styles" text[],
        "terrain_interests" text[],
        "unmounted_activities" text[],
        "usage_pattern" character varying,
        "travel_styles" text[],
        "travels_with_horses" character varying,
        "horses" jsonb,
        "trailer_size" character varying,
        "truck_trailer_length" character varying,
        "hookup_needs" text[],
        "profile_submitted_at" TIMESTAMP,
        "form_completed_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_traveler_profiles" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_traveler_profiles_user_id" ON "traveler_profiles" ("user_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_traveler_profiles_user_id"`);
    await queryRunner.query(`DROP TABLE "traveler_profiles"`);
  }
}
