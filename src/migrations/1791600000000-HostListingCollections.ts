import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hosts' own named lists of their listings ("Ireland 2027", "Summer
 * clinics"). Organizing only; travelers never see them. Additive.
 */
export class HostListingCollections1791600000000 implements MigrationInterface {
  name = 'HostListingCollections1791600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "host_listing_collections" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "owner_id" uuid NOT NULL,
        "name" varchar(60) NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_host_listing_collections" PRIMARY KEY ("id"),
        CONSTRAINT "FK_host_listing_collections_owner" FOREIGN KEY ("owner_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_host_listing_collections_owner_sort" ON "host_listing_collections" ("owner_id", "sort_order")`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "host_listing_collection_items" (
        "collection_id" uuid NOT NULL,
        "property_id" uuid NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_host_listing_collection_items" PRIMARY KEY ("collection_id", "property_id"),
        CONSTRAINT "FK_host_listing_collection_items_collection" FOREIGN KEY ("collection_id")
          REFERENCES "host_listing_collections"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_host_listing_collection_items_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_host_listing_collection_items_property" ON "host_listing_collection_items" ("property_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "host_listing_collection_items"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "host_listing_collections"`);
  }
}
