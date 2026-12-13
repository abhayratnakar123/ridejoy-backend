import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cancellation settlement: record who cancelled and how the money split.
 *
 * Until now a cancellation only ever recorded what the traveler got back.
 * Whatever was withheld stayed in the platform's Stripe balance unallocated —
 * the host was never credited for dates they had held, and the platform's own
 * service fee was refunded along with everything else.
 *
 * `cancelled_by` and `host_committed` are what make the split decidable after
 * the fact: by the time anyone looks, `status` is `cancelled` and the original
 * state is gone, and `cancel_reason` is free text.
 *
 * `host_committed` is backfilled from `confirmed_at` — a booking that was ever
 * confirmed is one the host committed to. The retained columns are NOT
 * backfilled: past bookings were settled under the old rules, and re-deriving
 * them would hand hosts payout balances they were never promised.
 *
 * The second half repairs `properties.rules`: the listing wizard defines
 * `nonRefundableDeposit` as a boolean toggle with the amount in
 * `nonRefundableDepositAmount`, but every listing in the wild stores the dollar
 * amount in the toggle key and has no amount key at all. `depositCentsFromRules`
 * therefore read `Number(undefined) || 0` and every deposit was worth nothing.
 */
export class AddCancellationSettlement1786500000000
  implements MigrationInterface
{
  name = 'AddCancellationSettlement1786500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings"
         ADD COLUMN IF NOT EXISTS "cancelled_by" varchar(16),
         ADD COLUMN IF NOT EXISTS "host_committed" boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS "host_retained_cents" integer NOT NULL DEFAULT 0,
         ADD COLUMN IF NOT EXISTS "platform_retained_cents" integer NOT NULL DEFAULT 0`,
    );

    await queryRunner.query(
      `UPDATE "bookings" SET "host_committed" = true
        WHERE "confirmed_at" IS NOT NULL AND "host_committed" = false`,
    );

    // Payout lookups scan for settled cancellations whose stay has ended.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_bookings_host_retention"
         ON "bookings" ("host_id", "status", "check_out_date")
       WHERE "host_retained_cents" > 0`,
    );

    /*
     * The amount was written into the toggle key. Move it to the key the engine
     * actually reads and set the toggle to a real boolean.
     *
     * Compared as jsonb (`> '0'::jsonb`) rather than cast to numeric. Postgres
     * does not promise to evaluate `jsonb_typeof(...) = 'number'` before the
     * other side of the AND, so a `::numeric` cast can be attempted against the
     * rows that already hold a proper boolean and abort the whole migration.
     * jsonb comparison is total — it never raises — so ordering stops mattering.
     */
    await queryRunner.query(
      `UPDATE "properties"
          SET "rules" = "rules"
                        - 'nonRefundableDeposit'
                        || jsonb_build_object(
                             'nonRefundableDeposit', true,
                             'nonRefundableDepositAmount', "rules"->'nonRefundableDeposit'
                           )
        WHERE jsonb_typeof("rules"->'nonRefundableDeposit') = 'number'
          AND "rules"->'nonRefundableDeposit' > '0'::jsonb`,
    );

    // A zero in the toggle key meant "no deposit", not "a deposit of nothing".
    await queryRunner.query(
      `UPDATE "properties"
          SET "rules" = jsonb_set("rules", '{nonRefundableDeposit}', 'false'::jsonb)
        WHERE jsonb_typeof("rules"->'nonRefundableDeposit') = 'number'
          AND "rules"->'nonRefundableDeposit' <= '0'::jsonb`,
    );
  }

  /**
   * The `rules` repair is deliberately not reversed: it corrected data that was
   * always malformed, and putting the amount back in the toggle key would
   * re-break every deposit on the platform.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_bookings_host_retention"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings"
         DROP COLUMN IF EXISTS "platform_retained_cents",
         DROP COLUMN IF EXISTS "host_retained_cents",
         DROP COLUMN IF EXISTS "host_committed",
         DROP COLUMN IF EXISTS "cancelled_by"`,
    );
  }
}
