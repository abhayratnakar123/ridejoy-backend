import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const BookingGroupStatus = {
  /** Checkout started; the traveler has not paid yet. */
  pending: 'pending',
  /** The shared payment settled and every booking in the cart was committed. */
  paid: 'paid',
  /** Released, superseded, expired, failed, or refunded as a whole. */
  cancelled: 'cancelled',
  /** A whole-cart refund failed — needs manual review. */
  disputed: 'disputed',
} as const;
export type BookingGroupStatus =
  (typeof BookingGroupStatus)[keyof typeof BookingGroupStatus];

/**
 * A cart checkout: several bookings with the same host, paid with ONE Stripe
 * PaymentIntent.
 *
 * Every listing in the cart is still an ordinary `bookings` row (linked back
 * here by `booking_group_id`), so host dashboards, payouts, reviews and
 * cancellations keep working per listing. The group only owns what is shared:
 * the PaymentIntent, its client secret, and the checkout hold.
 */
@Entity('booking_groups')
@Index(['travelerId'])
@Index(['status', 'holdExpiresAt'])
export class BookingGroup {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ type: 'uuid', name: 'traveler_id' })
  travelerId!: string;

  @Column({ type: 'uuid', name: 'host_id' })
  hostId!: string;

  @Column({
    type: 'enum',
    enum: ['pending', 'paid', 'cancelled', 'disputed'],
    enumName: 'booking_groups_status_enum',
    default: 'pending',
  })
  status!: BookingGroupStatus;

  /** Sum of the child bookings' `total_cents` — the amount charged. */
  @Column({ type: 'int', default: 0, name: 'total_cents' })
  totalCents!: number;

  @Column({ type: 'varchar', length: 8, default: 'usd' })
  currency!: string;

  @Column({
    type: 'varchar',
    length: 128,
    nullable: true,
    name: 'stripe_payment_intent_id',
  })
  stripePaymentIntentId!: string | null;

  @Column({ type: 'text', nullable: true, name: 'stripe_client_secret' })
  stripeClientSecret!: string | null;

  @Column({
    type: 'varchar',
    length: 32,
    nullable: true,
    name: 'payment_method',
  })
  paymentMethod!: string | null;

  /** Checkout hold shared by every booking in the cart. */
  @Column({ type: 'timestamp', nullable: true, name: 'hold_expires_at' })
  holdExpiresAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
