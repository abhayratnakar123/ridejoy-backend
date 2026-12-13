import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Indexes for the admin traveler timeline (events by traveler, newest first),
 * behavior reports (events by type over a window) and visit stories (events by
 * session). Additive only.
 */
export class UserEventsActorSessionIndexes1791400000000 implements MigrationInterface {
  name = 'UserEventsActorSessionIndexes1791400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_events_actor_created" ON "user_events" ("actor_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_events_type_created" ON "user_events" ("event_type", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_events_session" ON "user_events" ("session_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_user_events_session"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_user_events_type_created"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_user_events_actor_created"`,
    );
  }
}
