import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Repoints cancellation-policy foreign keys left aimed at the old table.
 *
 * Migration 1785900000000 was rewritten in place after an earlier version of it
 * had already run on some databases. That earlier version used the one-level
 * model, whose table was `property_cancellation_policies`; the rewrite renamed
 * it to `cancellation_policies` for the two-level model.
 *
 * On a database that ran the old version, re-running the rewritten migration
 * did NOT repair the difference, because every statement in it is guarded:
 * `ADD COLUMN IF NOT EXISTS` skipped the already-present column, and
 * `ADD CONSTRAINT … EXCEPTION WHEN duplicate_object` skipped the constraint —
 * which already existed under the same name, still referencing the old table.
 * Those guards protect against duplicates, not against divergence.
 *
 * The symptom is a foreign key violation on any attempt to attach a policy:
 *
 *   insert or update on table "properties" violates foreign key constraint
 *   "FK_properties_cancellation_policy"
 *
 * — because the id being written lives in `cancellation_policies` while the
 * constraint is checking `property_cancellation_policies`. NULL passes, which
 * is why listings are otherwise fine and no orphan rows exist.
 *
 * This migration drops any such constraint and recreates it against the right
 * table. It is written to be a no-op on a database that was always correct, and
 * on a fresh one where the old table never existed.
 *
 * The old `property_cancellation_policies` table is deliberately NOT dropped.
 * It may hold submissions from before the rewrite, and destroying host-authored
 * data to tidy up a schema is not a trade this migration is entitled to make.
 * Drop it by hand once you have confirmed it is empty or its contents are
 * accounted for.
 */
export class RepairCancellationPolicyFk1786000000000
  implements MigrationInterface
{
  name = 'RepairCancellationPolicyFk1786000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    /*
     * Each entry: the table holding the pointer, its column, and the constraint
     * name the rewritten migration expects. Both `properties` and `bookings`
     * carry a pointer; `users` is excluded because that column only ever
     * existed in the rewritten version, so its constraint is always correct.
     */
    const pointers: { table: string; column: string; constraint: string }[] = [
      {
        table: 'properties',
        column: 'cancellation_policy_id',
        constraint: 'FK_properties_cancellation_policy',
      },
      {
        table: 'bookings',
        column: 'cancellation_policy_id',
        constraint: 'FK_bookings_cancellation_policy',
      },
    ];

    for (const { table, column, constraint } of pointers) {
      // Skip tables that have not been given the column at all.
      const [{ present }] = (await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns
            WHERE table_name = $1 AND column_name = $2
         ) AS present`,
        [table, column],
      )) as { present: boolean }[];
      if (!present) continue;

      /*
       * Find whatever constraint currently guards this column, whatever it is
       * called — matching on the column rather than the name, so a constraint
       * left behind under the old naming is caught too.
       */
      const existing = (await queryRunner.query(
        `SELECT c.conname                                AS name,
                confrelid::regclass::text                AS target
           FROM pg_constraint c
           JOIN pg_attribute a
             ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'f'
            AND c.conrelid = $1::regclass
            AND a.attname  = $2`,
        [table, column],
      )) as { name: string; target: string }[];

      for (const fk of existing) {
        // Already pointing at the right table under the right name: leave it.
        if (fk.target === 'cancellation_policies' && fk.name === constraint) {
          continue;
        }
        await queryRunner.query(
          `ALTER TABLE "${table}" DROP CONSTRAINT "${fk.name}"`,
        );
      }

      /*
       * Any value that referenced the old table would fail the new constraint,
       * so clear those first. ON DELETE SET NULL is what the constraint does to
       * a vanished policy anyway, and a pointer into a table this listing no
       * longer resolves against carries no meaning worth preserving.
       */
      await queryRunner.query(
        `UPDATE "${table}" SET "${column}" = NULL
          WHERE "${column}" IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM "cancellation_policies" p WHERE p.id = "${column}"
            )`,
      );

      await queryRunner.query(`
        DO $$ BEGIN
          ALTER TABLE "${table}"
            ADD CONSTRAINT "${constraint}"
            FOREIGN KEY ("${column}") REFERENCES "cancellation_policies"("id")
            ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$
      `);
    }
  }

  /**
   * Deliberately empty.
   *
   * `up` repairs a constraint that was pointing at the wrong table; the only
   * thing to "revert" to is that broken state, and recreating it would break
   * the application again. Re-running `up` is safe, so recovery is forward.
   */
  public async down(): Promise<void> {
    // no-op
  }
}
