import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserEventsAndListingMetrics1783000000000
  implements MigrationInterface
{
  name = 'CreateUserEventsAndListingMetrics1783000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Append-only first-party analytics events. Deliberately no FKs: inserts
    // must never fail a user-facing request, actors may be anonymous, and
    // events may outlive their subjects. event_type is varchar (not a PG
    // enum) so adding new event types never needs a migration.
    await queryRunner.query(`
      CREATE TABLE "user_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "event_type" character varying(40) NOT NULL,
        "actor_id" uuid,
        "session_id" character varying(64),
        "subject_type" character varying(20),
        "subject_id" uuid,
        "owner_id" uuid,
        "data" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_events" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_user_events_owner_type_created" ON "user_events" ("owner_id", "event_type", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_events_subject_created" ON "user_events" ("subject_type", "subject_id", "created_at")`,
    );

    // Per-property per-day rollup filled by the nightly analytics cron.
    await queryRunner.query(`
      CREATE TABLE "listing_metrics_daily" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "property_id" uuid NOT NULL,
        "owner_id" uuid NOT NULL,
        "day" date NOT NULL,
        "views" integer NOT NULL DEFAULT 0,
        "saves" integer NOT NULL DEFAULT 0,
        "inquiries" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_listing_metrics_daily" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_listing_metrics_daily_property_day" UNIQUE ("property_id", "day"),
        CONSTRAINT "FK_listing_metrics_daily_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_listing_metrics_daily_owner_day" ON "listing_metrics_daily" ("owner_id", "day")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_listing_metrics_daily_owner_day"`,
    );
    await queryRunner.query(`DROP TABLE "listing_metrics_daily"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_user_events_subject_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_user_events_owner_type_created"`,
    );
    await queryRunner.query(`DROP TABLE "user_events"`);
  }
}
