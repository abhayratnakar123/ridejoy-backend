import { MigrationInterface, QueryRunner } from 'typeorm';

/** Deposit-now, pay-the-rest-monthly payment plans. Additive. */
export class PaymentPlans1792000000000 implements MigrationInterface {
  name = 'PaymentPlans1792000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "payment_plan" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "payment_plan" jsonb`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "booking_installments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "booking_id" uuid NOT NULL,
        "seq" integer NOT NULL,
        "amount_cents" integer NOT NULL,
        "due_date" date NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'scheduled',
        "stripe_payment_intent_id" varchar(255),
        "paid_at" TIMESTAMP WITH TIME ZONE,
        "attempt_count" integer NOT NULL DEFAULT 0,
        "next_attempt_at" TIMESTAMP WITH TIME ZONE,
        "last_error" varchar(300),
        "reminder_sent_at" TIMESTAMP WITH TIME ZONE,
        "refunded_cents" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_booking_installments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_booking_installments_booking" FOREIGN KEY ("booking_id")
          REFERENCES "bookings"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_booking_installments_booking_seq" ON "booking_installments" ("booking_id", "seq")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_booking_installments_status_due" ON "booking_installments" ("status", "due_date")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "booking_installments"`);
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "payment_plan"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN IF EXISTS "payment_plan"`,
    );
  }
}
