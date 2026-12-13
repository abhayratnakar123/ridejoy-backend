import { MigrationInterface, QueryRunner } from 'typeorm';

/** Share links opened before the app was installed, claimed on first launch. Additive. */
export class DeferredLinks1791700000000 implements MigrationInterface {
  name = 'DeferredLinks1791700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "deferred_links" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ip_hash" varchar(64) NOT NULL,
        "platform" varchar(10) NOT NULL,
        "path" varchar(80) NOT NULL,
        "claimed_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_deferred_links" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_deferred_links_lookup" ON "deferred_links" ("ip_hash", "platform", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "deferred_links"`);
  }
}
