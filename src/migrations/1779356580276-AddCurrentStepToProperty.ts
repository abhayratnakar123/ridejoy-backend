import { MigrationInterface, QueryRunner } from "typeorm";

export class AddCurrentStepToProperty1779356580276 implements MigrationInterface {
    name = 'AddCurrentStepToProperty1779356580276'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."UQ_traveler_profiles_user_id"`);
        await queryRunner.query(`ALTER TABLE "properties" ADD "current_step" integer DEFAULT '1'`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c6a21d213d3233f43f5646ebc7"`);
        await queryRunner.query(`ALTER TYPE "public"."id_verifications_status_enum" RENAME TO "id_verifications_status_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."id_verifications_status_enum" AS ENUM('pending', 'approved', 'rejected', 're_uploaded')`);
        await queryRunner.query(`ALTER TABLE "id_verifications" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "id_verifications" ALTER COLUMN "status" TYPE "public"."id_verifications_status_enum" USING "status"::"text"::"public"."id_verifications_status_enum"`);
        await queryRunner.query(`ALTER TABLE "id_verifications" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."id_verifications_status_enum_old"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a4fc30c2e0b993d5862f157e4f"`);
        await queryRunner.query(`ALTER TYPE "public"."reviews_status_enum" RENAME TO "reviews_status_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."reviews_status_enum" AS ENUM('pending', 'published', 'flagged', 'removed')`);
        await queryRunner.query(`ALTER TABLE "reviews" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "reviews" ALTER COLUMN "status" TYPE "public"."reviews_status_enum" USING "status"::"text"::"public"."reviews_status_enum"`);
        await queryRunner.query(`ALTER TABLE "reviews" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."reviews_status_enum_old"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_247926e3daeab8a5d1b15edde8"`);
        await queryRunner.query(`ALTER TYPE "public"."reports_category_enum" RENAME TO "reports_category_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."reports_category_enum" AS ENUM('harassment', 'scam', 'property_damage', 'safety', 'other')`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "category" TYPE "public"."reports_category_enum" USING "category"::"text"::"public"."reports_category_enum"`);
        await queryRunner.query(`DROP TYPE "public"."reports_category_enum_old"`);
        await queryRunner.query(`ALTER TYPE "public"."reports_status_enum" RENAME TO "reports_status_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."reports_status_enum" AS ENUM('open', 'in_review', 'resolved', 'dismissed')`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "status" TYPE "public"."reports_status_enum" USING "status"::"text"::"public"."reports_status_enum"`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "status" SET DEFAULT 'open'`);
        await queryRunner.query(`DROP TYPE "public"."reports_status_enum_old"`);
        await queryRunner.query(`ALTER TYPE "public"."reports_resolution_enum" RENAME TO "reports_resolution_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."reports_resolution_enum" AS ENUM('refunded', 'warned', 'suspended', 'no_action', 'other')`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "resolution" TYPE "public"."reports_resolution_enum" USING "resolution"::"text"::"public"."reports_resolution_enum"`);
        await queryRunner.query(`DROP TYPE "public"."reports_resolution_enum_old"`);
        await queryRunner.query(`ALTER TABLE "park_water_features" ALTER COLUMN "geometry" TYPE geography`);
        await queryRunner.query(`DROP INDEX "public"."IDX_331751c3a3788380f97ae20ad0"`);
        await queryRunner.query(`ALTER TYPE "public"."listings_status_enum" RENAME TO "listings_status_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."listings_status_enum" AS ENUM('draft', 'pending_approval', 'published', 'changes_requested', 'rejected', 'unpublished')`);
        await queryRunner.query(`ALTER TABLE "listings" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "listings" ALTER COLUMN "status" TYPE "public"."listings_status_enum" USING "status"::"text"::"public"."listings_status_enum"`);
        await queryRunner.query(`ALTER TABLE "listings" ALTER COLUMN "status" SET DEFAULT 'draft'`);
        await queryRunner.query(`DROP TYPE "public"."listings_status_enum_old"`);
        await queryRunner.query(`ALTER TYPE "public"."bookings_status_enum" RENAME TO "bookings_status_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."bookings_status_enum" AS ENUM('pending', 'confirmed', 'completed', 'cancelled', 'disputed')`);
        await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "status" TYPE "public"."bookings_status_enum" USING "status"::"text"::"public"."bookings_status_enum"`);
        await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."bookings_status_enum_old"`);
        await queryRunner.query(`CREATE INDEX "IDX_c6a21d213d3233f43f5646ebc7" ON "id_verifications" ("status", "uploaded_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_a4fc30c2e0b993d5862f157e4f" ON "reviews" ("status", "created_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_247926e3daeab8a5d1b15edde8" ON "reports" ("status", "created_at") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4a2da61da91c6b7a97dab398da" ON "traveler_profiles" ("user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_331751c3a3788380f97ae20ad0" ON "listings" ("status", "submitted_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_331751c3a3788380f97ae20ad0"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4a2da61da91c6b7a97dab398da"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_247926e3daeab8a5d1b15edde8"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a4fc30c2e0b993d5862f157e4f"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c6a21d213d3233f43f5646ebc7"`);
        await queryRunner.query(`CREATE TYPE "public"."bookings_status_enum_old" AS ENUM('cancelled', 'completed', 'confirmed', 'disputed', 'pending')`);
        await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "status" TYPE "public"."bookings_status_enum_old" USING "status"::"text"::"public"."bookings_status_enum_old"`);
        await queryRunner.query(`ALTER TABLE "bookings" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."bookings_status_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."bookings_status_enum_old" RENAME TO "bookings_status_enum"`);
        await queryRunner.query(`CREATE TYPE "public"."listings_status_enum_old" AS ENUM('changes_requested', 'draft', 'pending_approval', 'published', 'rejected', 'unpublished')`);
        await queryRunner.query(`ALTER TABLE "listings" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "listings" ALTER COLUMN "status" TYPE "public"."listings_status_enum_old" USING "status"::"text"::"public"."listings_status_enum_old"`);
        await queryRunner.query(`ALTER TABLE "listings" ALTER COLUMN "status" SET DEFAULT 'draft'`);
        await queryRunner.query(`DROP TYPE "public"."listings_status_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."listings_status_enum_old" RENAME TO "listings_status_enum"`);
        await queryRunner.query(`CREATE INDEX "IDX_331751c3a3788380f97ae20ad0" ON "listings" ("status", "submitted_at") `);
        await queryRunner.query(`ALTER TABLE "park_water_features" ALTER COLUMN "geometry" TYPE geography(Geometry,0)`);
        await queryRunner.query(`CREATE TYPE "public"."reports_resolution_enum_old" AS ENUM('no_action', 'other', 'refunded', 'suspended', 'warned')`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "resolution" TYPE "public"."reports_resolution_enum_old" USING "resolution"::"text"::"public"."reports_resolution_enum_old"`);
        await queryRunner.query(`DROP TYPE "public"."reports_resolution_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."reports_resolution_enum_old" RENAME TO "reports_resolution_enum"`);
        await queryRunner.query(`CREATE TYPE "public"."reports_status_enum_old" AS ENUM('dismissed', 'in_review', 'open', 'resolved')`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "status" TYPE "public"."reports_status_enum_old" USING "status"::"text"::"public"."reports_status_enum_old"`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "status" SET DEFAULT 'open'`);
        await queryRunner.query(`DROP TYPE "public"."reports_status_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."reports_status_enum_old" RENAME TO "reports_status_enum"`);
        await queryRunner.query(`CREATE TYPE "public"."reports_category_enum_old" AS ENUM('harassment', 'other', 'property_damage', 'safety', 'scam')`);
        await queryRunner.query(`ALTER TABLE "reports" ALTER COLUMN "category" TYPE "public"."reports_category_enum_old" USING "category"::"text"::"public"."reports_category_enum_old"`);
        await queryRunner.query(`DROP TYPE "public"."reports_category_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."reports_category_enum_old" RENAME TO "reports_category_enum"`);
        await queryRunner.query(`CREATE INDEX "IDX_247926e3daeab8a5d1b15edde8" ON "reports" ("status", "created_at") `);
        await queryRunner.query(`CREATE TYPE "public"."reviews_status_enum_old" AS ENUM('flagged', 'pending', 'published', 'removed')`);
        await queryRunner.query(`ALTER TABLE "reviews" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "reviews" ALTER COLUMN "status" TYPE "public"."reviews_status_enum_old" USING "status"::"text"::"public"."reviews_status_enum_old"`);
        await queryRunner.query(`ALTER TABLE "reviews" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."reviews_status_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."reviews_status_enum_old" RENAME TO "reviews_status_enum"`);
        await queryRunner.query(`CREATE INDEX "IDX_a4fc30c2e0b993d5862f157e4f" ON "reviews" ("status", "created_at") `);
        await queryRunner.query(`CREATE TYPE "public"."id_verifications_status_enum_old" AS ENUM('approved', 'pending', 're_uploaded', 'rejected')`);
        await queryRunner.query(`ALTER TABLE "id_verifications" ALTER COLUMN "status" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "id_verifications" ALTER COLUMN "status" TYPE "public"."id_verifications_status_enum_old" USING "status"::"text"::"public"."id_verifications_status_enum_old"`);
        await queryRunner.query(`ALTER TABLE "id_verifications" ALTER COLUMN "status" SET DEFAULT 'pending'`);
        await queryRunner.query(`DROP TYPE "public"."id_verifications_status_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."id_verifications_status_enum_old" RENAME TO "id_verifications_status_enum"`);
        await queryRunner.query(`CREATE INDEX "IDX_c6a21d213d3233f43f5646ebc7" ON "id_verifications" ("status", "uploaded_at") `);
        await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN "current_step"`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_traveler_profiles_user_id" ON "traveler_profiles" ("user_id") `);
    }

}
