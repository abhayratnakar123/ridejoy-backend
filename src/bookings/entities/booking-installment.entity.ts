import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const InstallmentStatus = {
  /** Not charged yet. */
  scheduled: 'scheduled',
  paid: 'paid',
  /** The last attempt was declined; another is planned at `nextAttemptAt`. */
  failed: 'failed',
  /** The booking ended before this was charged. Never charged. */
  cancelled: 'cancelled',
} as const;
export type InstallmentStatus =
  (typeof InstallmentStatus)[keyof typeof InstallmentStatus];

/**
 * One payment of a payment-plan booking.
 *
 * Payment 0 is the deposit and RideJoy's fee, charged at checkout on the
 * booking's own PaymentIntent (`bookings.stripe_payment_intent_id`). The rest
 * are charged to the saved card on their due dates, each on its own
 * PaymentIntent.
 *
 * `bookings.total_cents` on a plan booking is the money actually COLLECTED so
 * far — it grows as these are paid. Every refund and settlement rule reads it
 * that way, so a traveler can never be refunded more than they paid. The full
 * trip price is `bookings.payment_plan.tripTotalCents`.
 */
@Entity('booking_installments')
@Index(['bookingId', 'seq'], { unique: true })
@Index(['status', 'dueDate'])
export class BookingInstallment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'booking_id' })
  bookingId!: string;

  @Column({ type: 'int' })
  seq!: number;

  @Column({ type: 'int', name: 'amount_cents' })
  amountCents!: number;

  /** YYYY-MM-DD */
  @Column({ type: 'date', name: 'due_date' })
  dueDate!: string;

  @Column({ type: 'varchar', length: 16, default: InstallmentStatus.scheduled })
  status!: InstallmentStatus;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'stripe_payment_intent_id',
  })
  stripePaymentIntentId!: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'paid_at' })
  paidAt!: Date | null;

  @Column({ type: 'int', default: 0, name: 'attempt_count' })
  attemptCount!: number;

  @Column({ type: 'timestamptz', nullable: true, name: 'next_attempt_at' })
  nextAttemptAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true, name: 'last_error' })
  lastError!: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'reminder_sent_at' })
  reminderSentAt!: Date | null;

  /** How much of this payment has been refunded, in cents. */
  @Column({ type: 'int', default: 0, name: 'refunded_cents' })
  refundedCents!: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
