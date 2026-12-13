import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPropertyIdToReviews1782300000000
  implements MigrationInterface
{
  name = 'AddPropertyIdToReviews1782300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD "property_id" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reviews_property_id" ON "reviews" ("property_id")`,
    );
    // One review per traveler per property (only for listing reviews where
    // property_id is set — legacy user-to-user reviews keep property_id null).
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_reviews_author_property" ON "reviews" ("author_id", "property_id") WHERE "property_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_reviews_author_property"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_reviews_property_id"`);
    await queryRunner.query(`ALTER TABLE "reviews" DROP COLUMN "property_id"`);
  }
}
