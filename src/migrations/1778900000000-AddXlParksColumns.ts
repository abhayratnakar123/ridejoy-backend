import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddXlParksColumns1778900000000 implements MigrationInterface {
  name = 'AddXlParksColumns1778900000000';

  public async up(qr: QueryRunner): Promise<void> {
    // Widen park_code to accommodate state-park destination IDs (max 13 chars, but 32 is safe)
    await qr.query(`ALTER TABLE "parks" ALTER COLUMN "park_code" TYPE varchar(32)`);

    await qr.query(`ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "xl_destination_id" varchar(32)`);
    await qr.query(`ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "xl_approved" boolean NOT NULL DEFAULT false`);
    await qr.query(`ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "xl_primary_url" text`);
    await qr.query(`ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "xl_secondary_url" text`);
    await qr.query(`ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "xl_editorial" jsonb`);

    // Partial unique index — only enforced when the column is not null
    await qr.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_parks_xl_destination_id"
      ON "parks" ("xl_destination_id")
      WHERE "xl_destination_id" IS NOT NULL
    `);

    // Allow admin-uploaded photos that have no NPS source URL
    await qr.query(`ALTER TABLE "park_photos" ALTER COLUMN "nps_source_url" DROP NOT NULL`);
  }

  public async down(qr: QueryRunner): Promise<void> {
    await qr.query(`ALTER TABLE "park_photos" ALTER COLUMN "nps_source_url" SET NOT NULL`);
    await qr.query(`DROP INDEX IF EXISTS "UQ_parks_xl_destination_id"`);
    await qr.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "xl_editorial"`);
    await qr.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "xl_secondary_url"`);
    await qr.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "xl_primary_url"`);
    await qr.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "xl_approved"`);
    await qr.query(`ALTER TABLE "parks" DROP COLUMN IF EXISTS "xl_destination_id"`);
    await qr.query(`ALTER TABLE "parks" ALTER COLUMN "park_code" TYPE varchar(16)`);
  }
}
