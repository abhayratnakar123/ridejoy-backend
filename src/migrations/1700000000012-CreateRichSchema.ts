import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRichSchema1700000000012 implements MigrationInterface {
  name = 'CreateRichSchema1700000000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."id_verifications_status_enum" AS ENUM('pending', 'approved', 'rejected', 're_uploaded')`,
    );
    await queryRunner.query(
      `CREATE TABLE "id_verifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "image_url" text NOT NULL, "ocr_name" character varying(256), "status" "public"."id_verifications_status_enum" NOT NULL DEFAULT 'pending', "uploaded_at" TIMESTAMP NOT NULL DEFAULT now(), "reviewed_at" TIMESTAMP, "reviewed_by_admin_id" uuid, "rejection_reason" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_e141ddb73b47d0221712afac3ec" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a57831e11ac077c4c92ae33e89" ON "id_verifications" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c6a21d213d3233f43f5646ebc7" ON "id_verifications" ("status", "uploaded_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "roles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_648e3f5447f725579d7d4ffdfb7" UNIQUE ("name"), CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "user_roles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "role_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_23ed6f04fe43066df08379fd034" UNIQUE ("user_id", "role_id"), CONSTRAINT "PK_8acd5cf26ebd158416f477de799" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b23c65e50a758245a33ee35fda" ON "user_roles" ("role_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_87b8888186ca9769c960e92687" ON "user_roles" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."checkr_status_enum" AS ENUM('pending', 'clear', 'consider', 'suspended')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."host_type_enum" AS ENUM('individual', 'business', 'non_profit')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."stripe_connect_status_enum" AS ENUM('not_started', 'pending', 'enabled', 'disabled', 'restricted')`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying, "phone" character varying, "password_hash" character varying(255) NOT NULL, "first_name" character varying, "last_name" character varying, "profile_photo_url" character varying, "location_city" character varying, "location_state" character varying(2), "date_of_birth" TIMESTAMP, "email_verified" boolean NOT NULL DEFAULT false, "phone_verified" boolean NOT NULL DEFAULT false, "id_verified" boolean NOT NULL DEFAULT false, "id_document_url" character varying, "id_verified_at" TIMESTAMP, "checkr_report_id" character varying(64), "checkr_status" "public"."checkr_status_enum", "stripe_connect_account_id" character varying, "stripe_customer_id" character varying, "emergency_contact_name" character varying, "emergency_contact_phone" character varying, "about" character varying(500), "host_type" "public"."host_type_enum", "host_headline" character varying(100), "host_about" character varying(1000), "host_since" TIMESTAMP, "traveler_since" TIMESTAMP, "preferred_name" character varying, "address_street1" character varying, "address_street2" character varying, "address_city" character varying, "address_state" character varying(2), "address_zipcode" character varying(10), "id_document_front_key" character varying, "id_document_back_key" character varying, "id_document_front_url" character varying, "id_document_back_url" character varying, "id_documents_uploaded_at" TIMESTAMP, "terms_accepted_at" TIMESTAMP, "terms_version" character varying, "privacy_accepted_at" TIMESTAMP, "privacy_version" character varying, "background_check_consented_at" TIMESTAMP, "host_profile_completed_at" TIMESTAMP, "stripe_connect_status" "public"."stripe_connect_status_enum" NOT NULL DEFAULT 'not_started', "stripe_connect_completed_at" TIMESTAMP, "suspended" boolean NOT NULL DEFAULT false, "suspended_reason" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "UQ_a000cca60bcf04454e727699490" UNIQUE ("phone"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a000cca60bcf04454e72769949" ON "users" ("phone") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_97672ac88f789774dd47f7c8be" ON "users" ("email") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."checkr_report_status_enum" AS ENUM('pending', 'processing', 'completed', 'failed', 'suspended')`,
    );
    await queryRunner.query(
      `CREATE TABLE "checkr_reports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "checkr_candidate_id" character varying, "checkr_report_id" character varying, "status" "public"."checkr_report_status_enum" NOT NULL DEFAULT 'pending', "result" character varying, "initiated_at" TIMESTAMP NOT NULL DEFAULT now(), "completed_at" TIMESTAMP, "raw_payload" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_89df7e6fccdab69b777650c449a" UNIQUE ("checkr_report_id"), CONSTRAINT "PK_5a1d95ed75bcc967db1aecbac8a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_89df7e6fccdab69b777650c449" ON "checkr_reports" ("checkr_report_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_deb0941fd47235aa5e69155580" ON "checkr_reports" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reviews_status_enum" AS ENUM('pending', 'published', 'flagged', 'removed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "author_id" uuid NOT NULL, "recipient_id" uuid NOT NULL, "booking_id" uuid, "rating" smallint NOT NULL, "text" text, "photos" jsonb, "status" "public"."reviews_status_enum" NOT NULL DEFAULT 'pending', "flag_reasons" jsonb, "admin_notes" text, "published_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_231ae565c273ee700b283f15c1d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_02c0cea9d13a4193d8a0e11d2d" ON "reviews" ("recipient_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_7efc8ac1a6389e4e9317435ad2" ON "reviews" ("author_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a4fc30c2e0b993d5862f157e4f" ON "reviews" ("status", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_category_enum" AS ENUM('harassment', 'scam', 'property_damage', 'safety', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_status_enum" AS ENUM('open', 'in_review', 'resolved', 'dismissed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_resolution_enum" AS ENUM('refunded', 'warned', 'suspended', 'no_action', 'other')`,
    );
    await queryRunner.query(
      `CREATE TABLE "reports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reporter_id" uuid NOT NULL, "reported_user_id" uuid NOT NULL, "booking_id" uuid, "category" "public"."reports_category_enum" NOT NULL, "body" text NOT NULL, "screenshots" jsonb, "status" "public"."reports_status_enum" NOT NULL DEFAULT 'open', "resolution" "public"."reports_resolution_enum", "admin_notes" text, "resolved_at" TIMESTAMP, "resolved_by_admin_id" uuid, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_d9013193989303580053c0b5ef6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a9197bd0a7e06bb92648d9efed" ON "reports" ("reported_user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9459b9bf907a3807ef7143d2ea" ON "reports" ("reporter_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_247926e3daeab8a5d1b15edde8" ON "reports" ("status", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."co_host_status_enum" AS ENUM('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "co_hosts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "property_id" uuid NOT NULL, "primary_host_id" uuid NOT NULL, "co_host_user_id" uuid, "invite_email" character varying NOT NULL, "role_label" character varying, "token" character varying NOT NULL, "status" "public"."co_host_status_enum" NOT NULL DEFAULT 'PENDING', "invited_at" TIMESTAMP NOT NULL DEFAULT now(), "accepted_at" TIMESTAMP, "revoked_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_82d63eb08e6cfa9d876e7fdc671" UNIQUE ("token"), CONSTRAINT "unique_active_cohost" UNIQUE ("property_id", "status"), CONSTRAINT "PK_b08cc5050ac033fa28c2b9e0e8a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_82d63eb08e6cfa9d876e7fdc67" ON "co_hosts" ("token") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_747082f4f81a6e492d65aaadf5" ON "co_hosts" ("co_host_user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8fb0ede45ca87592b9a4b2a5b0" ON "co_hosts" ("primary_host_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_67605d199b09e6919716a497ff" ON "co_hosts" ("property_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "property_media" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "property_id" uuid NOT NULL, "media_type" character varying NOT NULL, "url" character varying NOT NULL, "caption" character varying, "alt_text" character varying, "display_order" integer NOT NULL DEFAULT '0', "is_cover" boolean NOT NULL DEFAULT false, "is_public" boolean NOT NULL DEFAULT true, "width" integer, "height" integer, "file_size" integer, "mime_type" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_d18a71a690f74cc103387bd67df" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_67946da6ce8ee95ef15a3fdd26" ON "property_media" ("is_cover") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9fe8b3d7c050dc53b5f03f5d5b" ON "property_media" ("media_type") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8f44a07b8e344393e360b2dd80" ON "property_media" ("property_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "property_calendars" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "property_id" uuid NOT NULL, "date" date NOT NULL, "is_available" boolean NOT NULL DEFAULT true, "is_blocked" boolean NOT NULL DEFAULT false, "price_override" double precision, "notes" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_13a1b424b314641849e8d5c6c04" UNIQUE ("property_id", "date"), CONSTRAINT "PK_7881290d58e9781188489ec6f9a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6f79657ebf136b92e5cc4a1e12" ON "property_calendars" ("date") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9d1a5401249739be8875a39216" ON "property_calendars" ("property_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "property_horse_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "property_id" uuid NOT NULL, "horse_capacity" integer, "stalls_available" integer, "stall_type" character varying, "stall_dimensions" character varying(50), "pasture_available" boolean NOT NULL DEFAULT false, "pasture_size_acres" double precision, "turnout_available" boolean NOT NULL DEFAULT false, "turnout_hours" character varying, "riding_arena" boolean NOT NULL DEFAULT false, "arena_type" character varying, "arena_dimensions" character varying(50), "arena_surface" text array NOT NULL DEFAULT '{}', "round_pen" boolean NOT NULL DEFAULT false, "round_pen_size" integer, "trails_available" boolean NOT NULL DEFAULT false, "trail_access" text, "wash_rack" boolean NOT NULL DEFAULT false, "hot_water_in_wash_rack" boolean NOT NULL DEFAULT false, "tack_room" boolean NOT NULL DEFAULT false, "feed_storage" boolean NOT NULL DEFAULT false, "hay_storage" boolean NOT NULL DEFAULT false, "trailer_parking" boolean NOT NULL DEFAULT false, "trailer_hookups" boolean NOT NULL DEFAULT false, "trailer_hookup_types" text array NOT NULL DEFAULT '{}', "trailer_size_limit" integer, "feed_provided" boolean NOT NULL DEFAULT false, "feed_type" character varying, "blanketing_service" boolean NOT NULL DEFAULT false, "holding_for_farrier" boolean NOT NULL DEFAULT false, "holding_for_vet" boolean NOT NULL DEFAULT false, "overnight_supervision" boolean NOT NULL DEFAULT false, "grooming_available" boolean NOT NULL DEFAULT false, CONSTRAINT "UQ_62802f590baf827e6adaf739780" UNIQUE ("property_id"), CONSTRAINT "REL_62802f590baf827e6adaf73978" UNIQUE ("property_id"), CONSTRAINT "PK_35a51ba39b84752bcb198ef50ed" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_62802f590baf827e6adaf73978" ON "property_horse_profiles" ("property_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."property_type_enum" AS ENUM('house', 'cabin', 'apartment', 'barn', 'rv_spot', 'tent_site', 'yurt', 'tiny_home', 'guest_house', 'lodge', 'ranch', 'farm')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."privacy_type_enum" AS ENUM('entire_place', 'private_room', 'shared_room')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."listing_status_enum" AS ENUM('draft', 'active', 'inactive', 'suspended', 'pending_review')`,
    );
    await queryRunner.query(
      `CREATE TABLE "properties" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "owner_id" uuid NOT NULL, "title" character varying NOT NULL, "description" character varying, "address" character varying, "address_line2" character varying, "city" character varying, "state" character varying, "zipcode" character varying, "country" character varying DEFAULT 'US', "latitude" double precision, "longitude" double precision, "property_type" "public"."property_type_enum", "privacy_type" "public"."privacy_type_enum", "status" "public"."listing_status_enum" NOT NULL DEFAULT 'draft', "published_at" TIMESTAMP, "guest_capacity" integer, "bedrooms" integer, "beds" integer, "bathrooms" double precision, "highlight" character varying(500), "base_price" double precision, "currency" character varying DEFAULT 'USD', "amenities" jsonb, "pricing" jsonb, "rules" jsonb, "details" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP, CONSTRAINT "PK_2d83bfa0b9fcd45dee1785af44d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5eeef8257702d8ab62c845d0d3" ON "properties" ("deleted_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8c9d99be1e9c59c3327dcd5eaa" ON "properties" ("base_price") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c5a33f52f19979ef4e49439790" ON "properties" ("city", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_12967393f41083331cfc0f7920" ON "properties" ("property_type") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9cd2513cd04f57c9967f640b0a" ON "properties" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_797b76e2d11a5bf755127d1aa6" ON "properties" ("owner_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "form_fields" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "step_id" uuid NOT NULL, "field_key" character varying NOT NULL, "type" character varying NOT NULL, "label" character varying NOT NULL, "placeholder" character varying, "help_text" character varying, "required" boolean NOT NULL DEFAULT false, "field_order" integer NOT NULL, "options" jsonb, "validations" jsonb, "visible_if" jsonb, "metadata" jsonb, CONSTRAINT "PK_dc4b73290f2926c3a7d7c92d1e1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c4410b52b9a53ecc79780e43c3" ON "form_fields" ("step_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "form_steps" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "form_id" uuid NOT NULL, "title" character varying NOT NULL, "description" character varying, "step_order" integer NOT NULL, "progress_percent" integer, CONSTRAINT "PK_4eb50e9ce2f611de911af388622" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3b3d1c474edfe91cd7a642a5e3" ON "form_steps" ("form_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."submission_status_enum" AS ENUM('draft', 'completed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "form_submissions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "form_id" uuid NOT NULL, "status" "public"."submission_status_enum" NOT NULL DEFAULT 'draft', "current_step" integer NOT NULL DEFAULT '1', "answers" jsonb NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_c4f6d7fa25c53737f649258ec55" UNIQUE ("user_id", "form_id"), CONSTRAINT "PK_fb6e1e9f26cda31c358a8a1530e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e640f81eb076cc88ca6bf28820" ON "form_submissions" ("user_id") `,
    );
    // host_type_enum already created above for users.host_type — reused for forms.profile_type
    await queryRunner.query(
      `CREATE TYPE "public"."form_status_enum" AS ENUM('draft', 'published', 'archived')`,
    );
    await queryRunner.query(
      `CREATE TABLE "forms" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "form_key" character varying NOT NULL, "profile_type" "public"."host_type_enum" NOT NULL, "version" integer NOT NULL, "status" "public"."form_status_enum" NOT NULL DEFAULT 'draft', "title" character varying NOT NULL, "description" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_cd924021f867f3cacd534aae235" UNIQUE ("form_key", "version"), CONSTRAINT "PK_ba062fd30b06814a60756f233da" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_25351e2758e6c9e6f95d15532c" ON "forms" ("profile_type", "status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "business_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "business_name" character varying, "business_street1" character varying, "business_street2" character varying, "business_city" character varying, "business_state" character varying, "business_zipcode" character varying, "primary_contact_first_name" character varying, "primary_contact_last_name" character varying, "primary_contact_phone" character varying, "primary_contact_email" character varying, "offers_overnight_boarding" boolean NOT NULL DEFAULT false, "offers_human_lodging" boolean NOT NULL DEFAULT false, "offers_haul_in_spot" boolean NOT NULL DEFAULT false, "offers_layover" boolean NOT NULL DEFAULT false, "offers_guided_overnight" boolean NOT NULL DEFAULT false, "offers_guided_day_only" boolean NOT NULL DEFAULT false, "rv_hookups" boolean NOT NULL DEFAULT false, "dry_rv_parking" boolean NOT NULL DEFAULT false, "boondocking" boolean NOT NULL DEFAULT false, "no_human_lodging" boolean NOT NULL DEFAULT false, "other_accommodations" character varying(100), "feed_and_watering" boolean NOT NULL DEFAULT false, "additional_bedding" boolean NOT NULL DEFAULT false, "shared_use_spaces" boolean NOT NULL DEFAULT false, "security_systems" boolean NOT NULL DEFAULT false, "riding_areas" boolean NOT NULL DEFAULT false, "riding_opportunities" text array NOT NULL DEFAULT '{}', "has_own_insurance" boolean, "insurance_document_key" character varying, "property_video_key" character varying, "max_guests" integer, "max_horses" integer, "max_trailer_size" character varying(50), "profile_submitted_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_1ceee77c549695cfc7c246224ef" UNIQUE ("user_id"), CONSTRAINT "REL_1ceee77c549695cfc7c246224e" UNIQUE ("user_id"), CONSTRAINT "PK_29525485b1db8e87caf6a5ef042" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_32b4fcaaad5ce26e7f765e95de" ON "business_profiles" ("max_horses") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_111e0018a2f607c98348f19d57" ON "business_profiles" ("offers_overnight_boarding") `,
    );
    await queryRunner.query(
      `CREATE TABLE "terms_acceptances" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "document_type" character varying NOT NULL, "document_version" character varying NOT NULL, "accepted_at" TIMESTAMP NOT NULL DEFAULT now(), "ip_address" character varying, "user_agent" character varying, CONSTRAINT "UQ_f2800f3e6cc3e77c315c6e38411" UNIQUE ("user_id", "document_type", "document_version"), CONSTRAINT "PK_6862bb2dab40bd9f9a6ec2098b8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0ad8494e64daf46b505bc6cdc9" ON "terms_acceptances" ("user_id", "document_type") `,
    );
    await queryRunner.query(
      `CREATE TABLE "business_hosts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "business_name" character varying NOT NULL, "business_phone" character varying, "business_email" character varying, "business_address_street1" character varying NOT NULL, "business_address_street2" character varying, "business_address_city" character varying NOT NULL, "business_address_state" character varying(2) NOT NULL, "business_address_zipcode" character varying(10) NOT NULL, "representative_name" character varying NOT NULL, "representative_title" character varying, "representative_email" character varying NOT NULL, "representative_phone" character varying NOT NULL, "business_license_number" character varying, "business_license_expiry" TIMESTAMP, "business_document_key" character varying, "business_document_uploaded_at" TIMESTAMP, "terms_accepted_at" TIMESTAMP, "terms_version" character varying, "privacy_accepted_at" TIMESTAMP, "privacy_version" character varying, "host_agreement_accepted_at" TIMESTAMP, "host_agreement_version" character varying, "business_profile_completed_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_65bafa3cfa0844506895339820d" UNIQUE ("user_id"), CONSTRAINT "REL_65bafa3cfa0844506895339820" UNIQUE ("user_id"), CONSTRAINT "PK_e1e538fcbc9df1fe96b22e16daf" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_65bafa3cfa0844506895339820" ON "business_hosts" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "password_reset_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "token_hash" character varying NOT NULL, "expires_at" TIMESTAMP NOT NULL, "consumed_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_91185d86d5d7557b19abbb2868b" UNIQUE ("token_hash"), CONSTRAINT "PK_d16bebd73e844c48bca50ff8d3d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_52ac39dd8a28730c63aeb428c9" ON "password_reset_tokens" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "otp_codes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid, "phone" character varying, "email" character varying, "code_hash" character varying NOT NULL, "purpose" character varying NOT NULL, "expires_at" TIMESTAMP NOT NULL, "consumed_at" TIMESTAMP, "attempts" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9d0487965ac1837d57fec4d6a26" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_eafeabd780506c9b0effa84d84" ON "otp_codes" ("user_id", "purpose") `,
    );
    await queryRunner.query(
      `CREATE TABLE "email_verification_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "token_hash" character varying NOT NULL, "email" character varying NOT NULL, "expires_at" TIMESTAMP NOT NULL, "consumed_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_c20ed35f3d31d486aabcd0564da" UNIQUE ("token_hash"), CONSTRAINT "PK_417a095bbed21c2369a6a01ab9a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fdcb77f72f529bf65c95d72a14" ON "email_verification_tokens" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."listings_status_enum" AS ENUM('draft', 'pending_approval', 'published', 'changes_requested', 'rejected', 'unpublished')`,
    );
    await queryRunner.query(
      `CREATE TABLE "listings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "host_id" uuid NOT NULL, "title" character varying(256) NOT NULL, "description" text, "status" "public"."listings_status_enum" NOT NULL DEFAULT 'draft', "submitted_at" TIMESTAMP, "admin_notes" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_520ecac6c99ec90bcf5a603cdcb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_84e4ec7a020583782114356070" ON "listings" ("host_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_331751c3a3788380f97ae20ad0" ON "listings" ("status", "submitted_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "refresh_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "token_hash" character varying NOT NULL, "family_id" character varying NOT NULL, "expires_at" TIMESTAMP NOT NULL, "revoked_at" TIMESTAMP, "replaced_by" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_a7838d2ba25be1342091b6695f1" UNIQUE ("token_hash"), CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d5e27da0cd39bc3bb2811fc8ba" ON "refresh_tokens" ("family_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a7838d2ba25be1342091b6695f" ON "refresh_tokens" ("token_hash") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3ddc983c5f7bcf132fd8732c3f" ON "refresh_tokens" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."bookings_status_enum" AS ENUM('pending', 'confirmed', 'completed', 'cancelled', 'disputed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "bookings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "listing_id" uuid NOT NULL, "traveler_id" uuid NOT NULL, "status" "public"."bookings_status_enum" NOT NULL DEFAULT 'pending', "total_cents" integer NOT NULL DEFAULT '0', "check_in_date" date, "check_out_date" date, "stripe_payment_intent_id" character varying(128), "cancelled_at" TIMESTAMP, "cancel_reason" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_bee6805982cc1e248e94ce94957" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f6d5c69c0f1fa4ec12101e1aa9" ON "bookings" ("traveler_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4514952fd3af4b4fd051e37885" ON "bookings" ("listing_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_48b267d894e32a25ebde4b207a" ON "bookings" ("status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "user_badges" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "badge_id" uuid NOT NULL, "awarded_at" TIMESTAMP NOT NULL DEFAULT now(), "awarded_by_admin_id" uuid, "reason" text, CONSTRAINT "UQ_201b6e34825dc5bd06181320bde" UNIQUE ("user_id", "badge_id"), CONSTRAINT "PK_0ca139216824d745a930065706a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_715b81e610ab276ff6603cfc8e" ON "user_badges" ("badge_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f1221d9b1aaa64b1f3c98ed46d" ON "user_badges" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "badges" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(128) NOT NULL, "description" text, "icon_url" text, "earn_criteria" text, "sort_order" smallint NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_8a651318b8de577e8e217676466" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_9c91fc9c4a4ae01712baad1e9f" ON "badges" ("name") `,
    );
    await queryRunner.query(
      `CREATE TABLE "admin_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "admin_user_id" uuid NOT NULL, "ip_address" inet, "user_agent" text, "started_at" TIMESTAMP NOT NULL DEFAULT now(), "ended_at" TIMESTAMP, CONSTRAINT "PK_38bb553c2372215d48de2306c5e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2ce40b369bb777665a14f9f963" ON "admin_sessions" ("admin_user_id", "started_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "admin_audit_log" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "admin_user_id" uuid NOT NULL, "action" character varying(64) NOT NULL, "target_type" character varying(32), "target_id" character varying(64), "payload" jsonb, "reason" text, "ip_address" inet, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9425be48a9c753f5753017c61b2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2ba956f2f5e968abad48da3504" ON "admin_audit_log" ("action", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3fe25b0c313e7af4a42d6f622f" ON "admin_audit_log" ("target_type", "target_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2a141dae528a245cda6d179d63" ON "admin_audit_log" ("admin_user_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" ADD CONSTRAINT "FK_87b8888186ca9769c960e926870" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" ADD CONSTRAINT "FK_b23c65e50a758245a33ee35fda1" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "checkr_reports" ADD CONSTRAINT "FK_deb0941fd47235aa5e691555800" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "co_hosts" ADD CONSTRAINT "FK_67605d199b09e6919716a497ff3" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "co_hosts" ADD CONSTRAINT "FK_8fb0ede45ca87592b9a4b2a5b03" FOREIGN KEY ("primary_host_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "co_hosts" ADD CONSTRAINT "FK_747082f4f81a6e492d65aaadf5f" FOREIGN KEY ("co_host_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_media" ADD CONSTRAINT "FK_8f44a07b8e344393e360b2dd808" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_calendars" ADD CONSTRAINT "FK_9d1a5401249739be8875a392165" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_horse_profiles" ADD CONSTRAINT "FK_62802f590baf827e6adaf739780" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "FK_797b76e2d11a5bf755127d1aa67" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_fields" ADD CONSTRAINT "FK_c4410b52b9a53ecc79780e43c36" FOREIGN KEY ("step_id") REFERENCES "form_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_steps" ADD CONSTRAINT "FK_3b3d1c474edfe91cd7a642a5e33" FOREIGN KEY ("form_id") REFERENCES "forms"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_submissions" ADD CONSTRAINT "FK_e640f81eb076cc88ca6bf28820e" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_submissions" ADD CONSTRAINT "FK_56176b21d723c3b3344305c48e1" FOREIGN KEY ("form_id") REFERENCES "forms"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" ADD CONSTRAINT "FK_1ceee77c549695cfc7c246224ef" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "terms_acceptances" ADD CONSTRAINT "FK_64be8234615202977baf55453ba" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_hosts" ADD CONSTRAINT "FK_65bafa3cfa0844506895339820d" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "FK_52ac39dd8a28730c63aeb428c9c" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "otp_codes" ADD CONSTRAINT "FK_318b850fc020b1e0f8670f66e12" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "FK_fdcb77f72f529bf65c95d72a147" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "refresh_tokens" ADD CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "refresh_tokens" DROP CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verification_tokens" DROP CONSTRAINT "FK_fdcb77f72f529bf65c95d72a147"`,
    );
    await queryRunner.query(
      `ALTER TABLE "otp_codes" DROP CONSTRAINT "FK_318b850fc020b1e0f8670f66e12"`,
    );
    await queryRunner.query(
      `ALTER TABLE "password_reset_tokens" DROP CONSTRAINT "FK_52ac39dd8a28730c63aeb428c9c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_hosts" DROP CONSTRAINT "FK_65bafa3cfa0844506895339820d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "terms_acceptances" DROP CONSTRAINT "FK_64be8234615202977baf55453ba"`,
    );
    await queryRunner.query(
      `ALTER TABLE "business_profiles" DROP CONSTRAINT "FK_1ceee77c549695cfc7c246224ef"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_submissions" DROP CONSTRAINT "FK_56176b21d723c3b3344305c48e1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_submissions" DROP CONSTRAINT "FK_e640f81eb076cc88ca6bf28820e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_steps" DROP CONSTRAINT "FK_3b3d1c474edfe91cd7a642a5e33"`,
    );
    await queryRunner.query(
      `ALTER TABLE "form_fields" DROP CONSTRAINT "FK_c4410b52b9a53ecc79780e43c36"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT "FK_797b76e2d11a5bf755127d1aa67"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_horse_profiles" DROP CONSTRAINT "FK_62802f590baf827e6adaf739780"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_calendars" DROP CONSTRAINT "FK_9d1a5401249739be8875a392165"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_media" DROP CONSTRAINT "FK_8f44a07b8e344393e360b2dd808"`,
    );
    await queryRunner.query(
      `ALTER TABLE "co_hosts" DROP CONSTRAINT "FK_747082f4f81a6e492d65aaadf5f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "co_hosts" DROP CONSTRAINT "FK_8fb0ede45ca87592b9a4b2a5b03"`,
    );
    await queryRunner.query(
      `ALTER TABLE "co_hosts" DROP CONSTRAINT "FK_67605d199b09e6919716a497ff3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "checkr_reports" DROP CONSTRAINT "FK_deb0941fd47235aa5e691555800"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" DROP CONSTRAINT "FK_b23c65e50a758245a33ee35fda1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_roles" DROP CONSTRAINT "FK_87b8888186ca9769c960e926870"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2a141dae528a245cda6d179d63"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3fe25b0c313e7af4a42d6f622f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2ba956f2f5e968abad48da3504"`,
    );
    await queryRunner.query(`DROP TABLE "admin_audit_log"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2ce40b369bb777665a14f9f963"`,
    );
    await queryRunner.query(`DROP TABLE "admin_sessions"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9c91fc9c4a4ae01712baad1e9f"`,
    );
    await queryRunner.query(`DROP TABLE "badges"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f1221d9b1aaa64b1f3c98ed46d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_715b81e610ab276ff6603cfc8e"`,
    );
    await queryRunner.query(`DROP TABLE "user_badges"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_48b267d894e32a25ebde4b207a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4514952fd3af4b4fd051e37885"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f6d5c69c0f1fa4ec12101e1aa9"`,
    );
    await queryRunner.query(`DROP TABLE "bookings"`);
    await queryRunner.query(`DROP TYPE "public"."bookings_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3ddc983c5f7bcf132fd8732c3f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a7838d2ba25be1342091b6695f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d5e27da0cd39bc3bb2811fc8ba"`,
    );
    await queryRunner.query(`DROP TABLE "refresh_tokens"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_331751c3a3788380f97ae20ad0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_84e4ec7a020583782114356070"`,
    );
    await queryRunner.query(`DROP TABLE "listings"`);
    await queryRunner.query(`DROP TYPE "public"."listings_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fdcb77f72f529bf65c95d72a14"`,
    );
    await queryRunner.query(`DROP TABLE "email_verification_tokens"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_eafeabd780506c9b0effa84d84"`,
    );
    await queryRunner.query(`DROP TABLE "otp_codes"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_52ac39dd8a28730c63aeb428c9"`,
    );
    await queryRunner.query(`DROP TABLE "password_reset_tokens"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_65bafa3cfa0844506895339820"`,
    );
    await queryRunner.query(`DROP TABLE "business_hosts"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0ad8494e64daf46b505bc6cdc9"`,
    );
    await queryRunner.query(`DROP TABLE "terms_acceptances"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_111e0018a2f607c98348f19d57"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_32b4fcaaad5ce26e7f765e95de"`,
    );
    await queryRunner.query(`DROP TABLE "business_profiles"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_25351e2758e6c9e6f95d15532c"`,
    );
    await queryRunner.query(`DROP TABLE "forms"`);
    await queryRunner.query(`DROP TYPE "public"."form_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."host_type_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e640f81eb076cc88ca6bf28820"`,
    );
    await queryRunner.query(`DROP TABLE "form_submissions"`);
    await queryRunner.query(`DROP TYPE "public"."submission_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3b3d1c474edfe91cd7a642a5e3"`,
    );
    await queryRunner.query(`DROP TABLE "form_steps"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c4410b52b9a53ecc79780e43c3"`,
    );
    await queryRunner.query(`DROP TABLE "form_fields"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_797b76e2d11a5bf755127d1aa6"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9cd2513cd04f57c9967f640b0a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_12967393f41083331cfc0f7920"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c5a33f52f19979ef4e49439790"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8c9d99be1e9c59c3327dcd5eaa"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5eeef8257702d8ab62c845d0d3"`,
    );
    await queryRunner.query(`DROP TABLE "properties"`);
    await queryRunner.query(`DROP TYPE "public"."listing_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."privacy_type_enum"`);
    await queryRunner.query(`DROP TYPE "public"."property_type_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_62802f590baf827e6adaf73978"`,
    );
    await queryRunner.query(`DROP TABLE "property_horse_profiles"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9d1a5401249739be8875a39216"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6f79657ebf136b92e5cc4a1e12"`,
    );
    await queryRunner.query(`DROP TABLE "property_calendars"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8f44a07b8e344393e360b2dd80"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9fe8b3d7c050dc53b5f03f5d5b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_67946da6ce8ee95ef15a3fdd26"`,
    );
    await queryRunner.query(`DROP TABLE "property_media"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_67605d199b09e6919716a497ff"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8fb0ede45ca87592b9a4b2a5b0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_747082f4f81a6e492d65aaadf5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_82d63eb08e6cfa9d876e7fdc67"`,
    );
    await queryRunner.query(`DROP TABLE "co_hosts"`);
    await queryRunner.query(`DROP TYPE "public"."co_host_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_247926e3daeab8a5d1b15edde8"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9459b9bf907a3807ef7143d2ea"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a9197bd0a7e06bb92648d9efed"`,
    );
    await queryRunner.query(`DROP TABLE "reports"`);
    await queryRunner.query(`DROP TYPE "public"."reports_resolution_enum"`);
    await queryRunner.query(`DROP TYPE "public"."reports_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."reports_category_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a4fc30c2e0b993d5862f157e4f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_7efc8ac1a6389e4e9317435ad2"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_02c0cea9d13a4193d8a0e11d2d"`,
    );
    await queryRunner.query(`DROP TABLE "reviews"`);
    await queryRunner.query(`DROP TYPE "public"."reviews_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_deb0941fd47235aa5e69155580"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_89df7e6fccdab69b777650c449"`,
    );
    await queryRunner.query(`DROP TABLE "checkr_reports"`);
    await queryRunner.query(`DROP TYPE "public"."checkr_report_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_97672ac88f789774dd47f7c8be"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a000cca60bcf04454e72769949"`,
    );
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "public"."stripe_connect_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."host_type_enum"`);
    await queryRunner.query(`DROP TYPE "public"."checkr_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_87b8888186ca9769c960e92687"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b23c65e50a758245a33ee35fda"`,
    );
    await queryRunner.query(`DROP TABLE "user_roles"`);
    await queryRunner.query(`DROP TABLE "roles"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c6a21d213d3233f43f5646ebc7"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a57831e11ac077c4c92ae33e89"`,
    );
    await queryRunner.query(`DROP TABLE "id_verifications"`);
    await queryRunner.query(
      `DROP TYPE "public"."id_verifications_status_enum"`,
    );
  }
}
