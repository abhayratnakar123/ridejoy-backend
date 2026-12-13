import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `contact_change_requests` — the two-step flow for changing the verified email
 * or phone on an account: a code to the contact already registered, then a code
 * to the new one, and only then is `users.email` / `users.phone` rewritten.
 *
 * The code hash lives on this row rather than in `otp_codes` because a code has
 * to be bound to one request at one stage — see the entity for why `otp_codes`
 * cannot express that. Requests are disposable state: nothing else references
 * them, and rows for a deleted user go with the user (FK ON DELETE CASCADE).
 */
export class AddContactChangeRequests1785500000000 implements MigrationInterface {
  name = 'AddContactChangeRequests1785500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DO $$ BEGIN
         CREATE TYPE "public"."contact_change_type_enum" AS ENUM('email', 'phone');
       EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );
    await queryRunner.query(
      `DO $$ BEGIN
         CREATE TYPE "public"."contact_change_stage_enum" AS ENUM('pending_current', 'pending_new', 'completed', 'cancelled');
       EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "contact_change_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "type" "public"."contact_change_type_enum" NOT NULL,
        "stage" "public"."contact_change_stage_enum" NOT NULL DEFAULT 'pending_current',
        "new_value" character varying NOT NULL,
        "current_value" character varying NOT NULL,
        "code_hash" character varying NOT NULL,
        "code_expires_at" TIMESTAMP NOT NULL,
        "attempts" integer NOT NULL DEFAULT 0,
        "resend_count" integer NOT NULL DEFAULT 0,
        "current_verified_at" TIMESTAMP,
        "completed_at" TIMESTAMP,
        "expires_at" TIMESTAMP NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_contact_change_requests" PRIMARY KEY ("id"),
        CONSTRAINT "FK_contact_change_requests_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    // Every lookup is "this user's request(s) of this type in this stage".
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_contact_change_requests_user_type_stage"
       ON "contact_change_requests" ("user_id", "type", "stage")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_contact_change_requests_user_type_stage"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "contact_change_requests"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."contact_change_stage_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."contact_change_type_enum"`,
    );
  }
}
