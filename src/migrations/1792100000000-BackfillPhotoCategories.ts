import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Photos saved without a category (Quick photos, older uploads) were invisible
 * to the listing editors, so hosts could not see or keep them when editing.
 * Put each one in its listing's main photo bucket. Data-only; down is a no-op
 * because the original null cannot be told apart afterwards and is not wanted.
 */
export class BackfillPhotoCategories1792100000000 implements MigrationInterface {
  name = 'BackfillPhotoCategories1792100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "property_media" m
         SET "category" = CASE p."listing_category"
                            WHEN 'horse_accommodation' THEN 'horse_facility'
                            ELSE 'guest'
                          END
        FROM "properties" p
       WHERE m."property_id" = p."id"
         AND m."media_type" = 'photo'
         AND (m."category" IS NULL OR btrim(m."category") = '')
    `);
  }

  public async down(): Promise<void> {}
}
