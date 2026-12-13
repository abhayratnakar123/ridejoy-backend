import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Day experiences now offer only two formats, Private and Group. Listings saved
 * with the retired "Public scheduled event" or "Book-on-demand" formats (and the
 * older `public_scheduled` spelling) become Group, the format both described:
 * several guests sharing a session.
 *
 * Not reversible: the original value is not kept, so `down` does nothing.
 */
export class CollapseExperienceFormatsToGroup1791300000000 implements MigrationInterface {
  name = 'CollapseExperienceFormatsToGroup1791300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "properties"
      SET "amenities" = jsonb_set("amenities", '{experienceFormat}', '"group"')
      WHERE jsonb_typeof("amenities") = 'object'
        AND "amenities"->>'experienceFormat' IN ('public_scheduled_event', 'book_on_demand', 'public_scheduled')
    `);
  }

  public async down(): Promise<void> {
    // The retired formats are gone from the wizard; there is nothing to restore.
  }
}
