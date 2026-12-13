import { MigrationInterface, QueryRunner } from "typeorm";

export class AddCoHostRole1777873300000 implements MigrationInterface {
  name = 'AddCoHostRole1777873300000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if co-host role already exists
    const existingRole = await queryRunner.query(
      `SELECT * FROM "roles" WHERE "name" = 'co-host'`,
    );

    if (existingRole.length === 0) {
      await queryRunner.query(
        `INSERT INTO "roles" ("id", "name", "description", "created_at", "updated_at") VALUES (uuid_generate_v4(), 'co-host', 'User can manage properties as a co-host', now(), now())`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "roles" WHERE "name" = 'co-host'`,
    );
  }
}
