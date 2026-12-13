import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Booking } from './booking.entity';

/**
 * Lifecycle of one refund decision.
 *
 * `settling` is the double-spend guard: an admin's decision claims the row in
 * a short transaction BEFORE Stripe is called, so two admins deciding at once
 * cannot both issue a refund, and the Stripe call itself never runs inside a
 * database transaction.
 *
 * `failed` means Stripe rejected the refund; the booking is parked as
 * `disputed` (its existing meaning) and re-deciding retries.
 */
export const RefundAdjudicationStatus = {
  pending: 'pending',
  settling: 'settling',
  settled: 'settled',
  failed: 'failed',
} as const;
export type RefundAdjudicationStatus =
  (typeof RefundAdjudicationStatus)[keyof typeof RefundAdjudicationStatus];

/** Who triggered the cancellation that opened this adjudication. */
export const AdjudicationCancelledBy = {
  traveler: 'traveler',
  host: 'host',
  system: 'system',
} as const;
export type AdjudicationCancelledBy =
  (typeof AdjudicationCancelledBy)[keyof typeof AdjudicationCancelledBy];

/**
 * An open question: "this booking was cancelled under a custom policy — how
 * much does the traveler get back?"
 *
 * Deliberately a sibling table rather than a new `BookingStatus`. The booking
 * itself still goes to `cancelled` (the dates are released, the traveler sees
 * a cancelled trip); only the money is undecided. Adding a status value would
 * instead ripple through every `status IN (...)` filter in the booking
 * endpoints, crons, host dashboard and analytics — and `disputed` already
 * means something different ("Stripe refund failed, needs manual fix").
 *
 * The row is self-contained: it carries its own copy of the policy snapshot
 * and the totals, so the admin screen never has to re-derive what the engine
 * saw at cancel time.
 */
@Entity('booking_refund_adjudications')
@Index(['status', 'createdAt'])
export class BookingRefundAdjudication {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Unique — a booking can only be adjudicated once. */
  @Column({ type: 'uuid', unique: true, name: 'booking_id' })
  bookingId!: string;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking!: Booking;

  @Column({ type: 'uuid', nullable: true, name: 'policy_id' })
  policyId!: string | null;

  /** Copied off the booking so this row stands alone in the admin queue. */
  @Column({ type: 'jsonb', name: 'policy_snapshot' })
  policySnapshot!: Record<string, unknown>;

  /** Booking total at cancel time — display, and the upper clamp on a decision. */
  @Column({ type: 'int', name: 'total_cents' })
  totalCents!: number;

  /**
   * What the tier ladder computed. A suggestion the admin screen pre-fills,
   * never an amount that moves on its own.
   */
  @Column({ type: 'int', name: 'suggested_refund_cents' })
  suggestedRefundCents!: number;

  /** What the engine saw. Stored because admins will ask, and `now` moves on. */
  @Column({ type: 'int', name: 'days_until_check_in' })
  daysUntilCheckIn!: number;

  @Column({ type: 'varchar', length: 16, name: 'cancelled_by' })
  cancelledBy!: AdjudicationCancelledBy;

  @Column({ type: 'text', nullable: true, name: 'cancel_reason' })
  cancelReason!: string | null;

  @Column({
    type: 'enum',
    enum: ['pending', 'settling', 'settled', 'failed'],
    enumName: 'refund_adjudication_status_enum',
    default: 'pending',
  })
  status!: RefundAdjudicationStatus;

  @Column({ type: 'int', nullable: true, name: 'decided_refund_cents' })
  decidedRefundCents!: number | null;

  @Column({ type: 'text', nullable: true, name: 'decision_notes' })
  decisionNotes!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'decided_at' })
  decidedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'decided_by_admin_id' })
  decidedByAdminId!: string | null;

  /** Stripe's error when settlement failed, for the retry screen. */
  @Column({ type: 'text', nullable: true, name: 'failure_reason' })
  failureReason!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
