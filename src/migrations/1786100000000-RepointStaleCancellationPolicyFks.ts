import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Repoints EVERY foreign key still aimed at `property_cancellation_policies`.
 *
 * Third and final instalment of the same fault. Migration 1785900000000 was
 * rewritten in place after an earlier version had already run, and the earlier
 * version used `property_cancellation_policies` where the rewrite uses
 * `cancellation_policies`. Re-running the rewritten migration repaired nothing,
 * because its guards (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`,
 * `ADD CONSTRAINT … EXCEPTION WHEN duplicate_object`) all skip an object that
 * already exists — including one that exists in the wrong shape.
 *
 * 1786000000000 fixed `properties` and `bookings` by naming them explicitly. It
 * missed `booking_refund_adjudications`, whose `policy_id` FK was created by the
 * old version too, so a traveler cancelling under a custom policy hit a
 * constraint violation inside `cancelBooking`'s transaction and every statement
 * after it failed with `25P02 current transaction is aborted`.
 *
 * Naming tables was the mistake. This migration asks the catalogue instead:
 * every FK that references the old table gets repointed, whatever it is called
 * and whichever table it lives on. Nothing left behind depends on my having
 * remembered the full list.
 *
 * No-op on a database that never ran the old version, and on one already
 * repaired.
 */
export class RepointStaleCancellationPolicyFks1786100000000 implements MigrationInterface {
  name = 'RepointStaleCancellationPolicyFks1786100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Nothing to repoint if the old table was never created here.
    const [{ present }] = (await queryRunner.query(
      `SELECT to_regclass('public.property_cancellation_policies') IS NOT NULL AS present`,
    )) as { present: boolean }[];
    if (!present) return;

    /*
     * Every FK pointing at the old table, with the column it guards. Read from
     * pg_catalog rather than a hand-written list — that list is what went wrong
     * last time.
     */
    const stale = (await queryRunner.query(
      `SELECT c.conname                     AS name,
              c.conrelid::regclass::text    AS tbl,
              a.attname                     AS col
         FROM pg_constraint c
         JOIN pg_attribute a
           ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.contype = 'f'
          AND c.confrelid = 'public.property_cancellation_policies'::regclass`,
    )) as { name: string; tbl: string; col: string }[];

    for (const fk of stale) {
      await queryRunner.query(
        `ALTER TABLE "${fk.tbl}" DROP CONSTRAINT "${fk.name}"`,
      );

      /*
       * Any id that only resolves in the old table would fail the new
       * constraint. Null it — ON DELETE SET NULL is what these constraints do
       * to a vanished policy anyway, and a pointer the application can no
       * longer resolve carries no meaning worth keeping.
       */
      await queryRunner.query(
        `UPDATE "${fk.tbl}" SET "${fk.col}" = NULL
          WHERE "${fk.col}" IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM "cancellation_policies" p WHERE p.id = "${fk.col}"
            )`,
      );

      await queryRunner.query(`
        DO $$ BEGIN
          ALTER TABLE "${fk.tbl}"
            ADD CONSTRAINT "${fk.name}"
            FOREIGN KEY ("${fk.col}") REFERENCES "cancellation_policies"("id")
            ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$
      `);
    }
  }

  /**
   * Deliberately empty — the only state to revert to is the broken one, and
   * recreating it would break the application again. Recovery is forward.
   */
  public async down(): Promise<void> {
    // no-op
  }
}
