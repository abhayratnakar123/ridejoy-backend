import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateParkAlerts1700000000003 implements MigrationInterface {
  name = 'CreateParkAlerts1700000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "park_alerts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "park_id" uuid NOT NULL, "nps_id" character varying(64) NOT NULL, "title" text NOT NULL, "description" text, "category" character varying(32) NOT NULL, "url" text, "is_active" boolean NOT NULL DEFAULT true, "last_indexed_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_372db7c2f4da8effbd95e54b4a9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_2960c672b92a6c617b1928a1c5" ON "park_alerts" ("nps_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2ea1df0201467b93f2e44b3bfb" ON "park_alerts" ("park_id", "is_active") `,
    );
    await queryRunner.query(
      `ALTER TABLE "park_alerts" ADD CONSTRAINT "FK_0ec9c910218fac4d10f532dcac9" FOREIGN KEY ("park_id") REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "park_alerts" DROP CONSTRAINT "FK_0ec9c910218fac4d10f532dcac9"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2ea1df0201467b93f2e44b3bfb"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2960c672b92a6c617b1928a1c5"`,
    );
    await queryRunner.query(`DROP TABLE "park_alerts"`);
  }
}
