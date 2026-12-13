import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const BookingStatus = {
  pending: 'pending',
  awaiting_host: 'awaiting_host', // request-to-book: waiting for host approval
  confirmed: 'confirmed',
  completed: 'completed',
  cancelled: 'cancelled',
  disputed: 'disputed',
} as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

export const BookingType = {
  instant: 'instant',
  request: 'request',
} as const;
export type BookingType = (typeof BookingType)[keyof typeof BookingType];

/** Which host-set maximum a party exceeded, and by how much. */
export interface CapacityOverageBreach {
  gate: 'units' | 'guests' | 'horses';
  /** The host's number, as it stood when the booking was made. */
  limit: number;
  /** What this booking asked for. */
  requested: number;
}

/**
 * The record of an auto-conversion from `instant` to `request`.
 *
 * `summary` is rendered once, at purchase, so every later screen and message
 * says the same thing without re-deriving it from limits that may have changed
 * since.
 */
export interface CapacityOverageSnapshot {
  breaches: CapacityOverageBreach[];
  /** Host-facing one-liner: "Party of 6 — your maximum is 4 guests". */
  summary: string;
  convertedAt: string;
}

export const PaymentStatus = {
  pending: 'pending',
  /**
   * Charge is in flight but not yet settled. BNPL (Affirm / Klarna / Cash App
   * Afterpay) reports `payment_intent.processing` after the traveler finishes
   * the lender's flow but before Stripe finalizes — sometimes minutes later.
   * A booking here must never be treated as abandoned or as paid.
   */
  processing: 'processing',
  succeeded: 'succeeded',
  failed: 'failed',
  refunded: 'refunded',
  partial_refund: 'partial_refund',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const HostApprovalStatus = {
  not_required: 'not_required',
  pending: 'pending',
  approved: 'approved',
  declined: 'declined',
} as const;
export type HostApprovalStatus =
  (typeof HostApprovalStatus)[keyof typeof HostApprovalStatus];

/**
 * Who ended a booking. Only `traveler` ever causes money to be withheld —
 * everything else is a full refund, because the traveler did not choose to
 * back out.
 */
export const CancelledBy = {
  traveler: 'traveler',
  host: 'host',
  admin: 'admin',
  system: 'system',
} as const;
export type CancelledBy = (typeof CancelledBy)[keyof typeof CancelledBy];

/** What a traveler agreed to when they chose a payment plan. */
export interface BookingPaymentPlan {
  tripTotalCents: number;
  /** Charged at checkout: the host's deposit plus RideJoy's fee. */
  firstChargeCents: number;
  hostDepositCents: number;
  /** YYYY-MM-DD — the last payment's date. */
  balanceDueDate: string;
  agreedAt: string;
  /** Stripe payment method later payments are charged to. */
  paymentMethodId?: string | null;
  stripeCustomerId: string;
}

@Entity('bookings')
@Index(['status'])
@Index(['listingId'])
@Index(['travelerId'])
@Index(['propertyId'])
@Index(['hostId'])
@Index(['propertyId', 'status', 'checkInDate', 'checkOutDate'])
export class Booking {
  @PrimaryGeneratedColumn('uuid') id!: string;

  /** propertyId → direct FK to properties (for traveler booking flow) */
  @Column({ type: 'uuid', name: 'property_id', nullable: true })
  propertyId!: string | null;

  /** hostId → owner of the property */
  @Column({ type: 'uuid', name: 'host_id', nullable: true })
  hostId!: string | null;

  /** listingId → FK to listings table (kept for legacy / admin approval flow) */
  @Column({ type: 'uuid', name: 'listing_id', nullable: true })
  listingId!: string | null;

  @Column({ type: 'uuid', name: 'traveler_id' })
  travelerId!: string;

  /**
   * Cart checkout this booking was paid in, when several listings from the same
   * host were bought with one PaymentIntent. Null for every single booking —
   * that null is what keeps them on the original code paths. A booking in a
   * group shares `stripePaymentIntentId` with its siblings, so any refund for
   * it must name its own amount.
   */
  @Index()
  @Column({ type: 'uuid', name: 'booking_group_id', nullable: true })
  bookingGroupId!: string | null;

  @Column({
    type: 'enum',
    enum: [
      'pending',
      'awaiting_host',
      'confirmed',
      'completed',
      'cancelled',
      'disputed',
    ],
    enumName: 'bookings_status_enum',
    default: 'pending',
  })
  status!: BookingStatus;

  @Column({
    type: 'enum',
    enum: ['instant', 'request'],
    enumName: 'bookings_type_enum',
    default: 'instant',
    name: 'booking_type',
  })
  bookingType!: BookingType;

  @Column({
    type: 'enum',
    enum: [
      'pending',
      'processing',
      'succeeded',
      'failed',
      'refunded',
      'partial_refund',
    ],
    enumName: 'bookings_payment_status_enum',
    default: 'pending',
    name: 'payment_status',
  })
  paymentStatus!: PaymentStatus;

  /**
   * Stripe payment method type that actually settled the charge, e.g. `card`,
   * `affirm`, `klarna`, `cashapp`. Recorded on payment success so ops can tell a
   * BNPL-financed booking apart *before* touching a refund: BNPL refunds are
   * async and, on Affirm, non-cancellable once submitted. Null for legacy rows
   * and for bookings that never completed payment.
   */
  @Column({
    type: 'varchar',
    length: 32,
    nullable: true,
    name: 'payment_method',
  })
  paymentMethod!: string | null;

  /** Amount actually refunded to the traveler in cents (0 = no refund, matches totalCents = full refund) */
  @Column({ type: 'integer', default: 0, name: 'refund_amount_cents' })
  refundAmountCents!: number;

  @Column({
    type: 'enum',
    enum: ['not_required', 'pending', 'approved', 'declined'],
    enumName: 'bookings_host_approval_status_enum',
    default: 'not_required',
    name: 'host_approval_status',
  })
  hostApprovalStatus!: HostApprovalStatus;

  /** Total in cents (base nights + service fee) */
  @Column({ type: 'int', default: 0, name: 'total_cents' })
  totalCents!: number;

  /** Base amount (nights × price) in cents, before fees */
  @Column({ type: 'int', default: 0, name: 'base_amount_cents' })
  baseAmountCents!: number;

  /** Service fee in cents (e.g., 10% of base) */
  @Column({ type: 'int', default: 0, name: 'service_fees_cents' })
  serviceFeesCents!: number;

  @Column({ type: 'varchar', length: 8, default: 'usd' })
  currency!: string;

  @Column({ type: 'integer', default: 1, name: 'guest_count' })
  guestCount!: number;

  /**
   * How many of the property's units (rooms / cabins / stalls) this booking
   * occupies. Defaults to 1 — on a single-unit property that is the whole
   * place, which is what every booking made before multi-unit inventory
   * existed meant.
   */
  @Column({ type: 'integer', default: 1, name: 'units_count' })
  unitsCount!: number;

  @Column({ type: 'date', nullable: true, name: 'check_in_date' })
  checkInDate!: string | null;

  @Column({ type: 'date', nullable: true, name: 'check_out_date' })
  checkOutDate!: string | null;

  /**
   * The traveler booked a single date (a day experience), not a stay.
   *
   * `checkOutDate` above is still `checkInDate + 1 day` — every availability
   * query in this codebase reads a half-open range, and a row whose check-out
   * equals its check-in is an empty range that host blackouts and overlap
   * checks would both miss. This flag is what tells the API, the emails and the
   * host that the +1 is bookkeeping, not a night the traveler asked for.
   */
  @Column({ type: 'boolean', default: false, name: 'is_day_use' })
  isDayUse!: boolean;

  /**
   * Which recurring day-experience time slot this booking claimed, snapshotted
   * at creation from the listing's `recurringSchedule.slots`. Null for
   * bookings on listings with no slots configured. Frozen rather than
   * re-derived so a host editing slots later can't retroactively change what
   * an existing booking says it booked.
   */
  @Column({ type: 'varchar', length: 5, nullable: true, name: 'slot_start_time' })
  slotStartTime!: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true, name: 'slot_end_time' })
  slotEndTime!: string | null;

  @Column({
    type: 'varchar',
    length: 128,
    nullable: true,
    name: 'stripe_payment_intent_id',
  })
  stripePaymentIntentId!: string | null;

  @Column({ type: 'text', nullable: true, name: 'stripe_client_secret' })
  stripeClientSecret!: string | null;

  /**
   * Soft-hold expiry for a `pending` booking. While a booking sits in `pending`
   * (traveler is in the Stripe checkout sheet) it temporarily holds the dates.
   * The availability check only treats a pending booking as blocking while
   * `holdExpiresAt > now()`, so an abandoned checkout frees the dates the moment
   * this passes — no need to wait for the cleanup cron. Null for non-pending /
   * legacy rows.
   */
  @Column({ type: 'timestamp', nullable: true, name: 'hold_expires_at' })
  holdExpiresAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  // Guests breakdown
  @Column({ type: 'integer', default: 1, name: 'adult_count' })
  adultCount!: number;

  @Column({ type: 'integer', default: 0, name: 'children_0_2_count' })
  children02Count!: number;

  @Column({ type: 'integer', default: 0, name: 'children_3_8_count' })
  children38Count!: number;

  @Column({ type: 'integer', default: 0, name: 'adolescents_count' })
  adolescentsCount!: number;

  @Column({ type: 'integer', default: 0, name: 'horse_count' })
  horseCount!: number;

  // Saved Horse & Custom Guest Horse details
  @Column({ type: 'uuid', nullable: true, name: 'saved_horse_id' })
  savedHorseId!: string | null;

  @Column({ type: 'integer', default: 0, name: 'guest_horse_count' })
  guestHorseCount!: number;

  @Column({ type: 'varchar', nullable: true, name: 'guest_horse_birthday' })
  guestHorseBirthday!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'guest_horse_gender' })
  guestHorseGender!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'guest_horse_breed' })
  guestHorseBreed!: string | null;

  // Pets
  @Column({ type: 'integer', default: 0, name: 'dog_count' })
  dogCount!: number;

  @Column({ type: 'integer', default: 0, name: 'cat_count' })
  catCount!: number;

  // Discounts
  @Column({ type: 'varchar', nullable: true, name: 'discount_code' })
  discountCode!: string | null;

  // Additional Services (Booleans)
  @Column({ type: 'boolean', default: false, name: 'feed_turnout_service' })
  feedTurnoutService!: boolean;

  @Column({ type: 'boolean', default: false, name: 'additional_hay' })
  additionalHay!: boolean;

  @Column({ type: 'boolean', default: false, name: 'additional_bedding' })
  additionalBedding!: boolean;

  @Column({ type: 'boolean', default: false, name: 'mucking_services' })
  muckingServices!: boolean;

  // Required Acknowledgements (Booleans)
  @Column({ type: 'boolean', default: false, name: 'confirm_rig_fit' })
  confirmRigFit!: boolean;

  @Column({
    type: 'boolean',
    default: false,
    name: 'confirm_health_certifications',
  })
  confirmHealthCertifications!: boolean;

  @Column({ type: 'boolean', default: false, name: 'purchase_trip_insurance' })
  purchaseTripInsurance!: boolean;

  /** Full price breakdown as sent by the frontend */
  @Column({ type: 'jsonb', nullable: true, name: 'price_breakdown' })
  priceBreakdown!: Record<string, number> | null;

  @Column({ type: 'timestamp', nullable: true, name: 'confirmed_at' })
  confirmedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'host_approved_at' })
  hostApprovedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'host_declined_at' })
  hostDeclinedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'cancelled_at' })
  cancelledAt!: Date | null;

  @Column({ type: 'text', nullable: true, name: 'cancel_reason' })
  cancelReason!: string | null;

  /**
   * Who ended the booking. `cancelReason` is free text and has always been the
   * only record of this, which is no basis for moving money — the settlement
   * below withholds nothing unless the traveler is the one who backed out.
   */
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'cancelled_by' })
  cancelledBy!: CancelledBy | null;

  /**
   * The host had committed to this stay before it was cancelled — an instant
   * booking that reached `confirmed`, or a request the host approved.
   *
   * Recorded rather than derived, because by cancellation time `status` is
   * `cancelled` and the original state is gone. It decides whether the host is
   * owed their non-refundable deposit: before approval they have given up
   * nothing, so they retain nothing.
   */
  @Column({ type: 'boolean', default: false, name: 'host_committed' })
  hostCommitted!: boolean;

  /**
   * The host's share of money withheld from this cancellation, in cents, before
   * the host service fee. Credited to their payout balance once the stay would
   * have ended — see `PayoutsService.getBalance`.
   */
  @Column({ type: 'integer', default: 0, name: 'host_retained_cents' })
  hostRetainedCents!: number;

  /** RideJoy's share of money withheld from this cancellation, in cents. */
  @Column({ type: 'integer', default: 0, name: 'platform_retained_cents' })
  platformRetainedCents!: number;

  /**
   * The custom cancellation policy version in force when this booking was
   * taken. Null on a preset listing.
   */
  @Column({ type: 'uuid', nullable: true, name: 'cancellation_policy_id' })
  cancellationPolicyId!: string | null;

  /**
   * The cancellation terms frozen at purchase time — see
   * `bookings/cancellation-policy.ts` for the shape and how it is read.
   *
   * Without this a host editing their policy mid-stay would retroactively
   * change what a traveler is owed. Null on every booking taken before
   * snapshots existed, which resolves to the live `properties.rules` preset
   * exactly as it did before.
   */
  @Column({
    type: 'jsonb',
    nullable: true,
    name: 'cancellation_policy_snapshot',
  })
  cancellationPolicySnapshot!: Record<string, unknown> | null;

  /**
   * Why an otherwise-instant booking became a host-approval request: the party
   * exceeded a maximum the host set on their listing.
   *
   * Frozen at purchase, like the pricing and cancellation snapshots beside it.
   * A host who edits their capacity the next day must not change what the
   * approval screen says they agreed to look at — and every later capacity
   * re-check measures this booking at these limits rather than its full size,
   * because the overage is exactly what is being approved, not a race with
   * another traveler. See `AvailabilityService.recheckRequestFor`.
   *
   * Null on every ordinary booking, which also makes converted ones queryable.
   */
  @Column({ type: 'jsonb', nullable: true, name: 'capacity_overage' })
  capacityOverage!: CapacityOverageSnapshot | null;

  /**
   * Request bookings only: when an unanswered request is auto-cancelled and
   * refunded. 24h, 7, 14 or 25 days depending on how far ahead of check-in it
   * was booked — see `hostResponseDeadline`. Null on instant bookings.
   */
  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'host_response_deadline',
  })
  hostResponseDeadline!: Date | null;

  /**
   * When the traveler accepted the Release of Liability agreement for this
   * booking. Null = not accepted. Server-stamped from the
   * `acceptReleaseOfLiability` flag on the create request.
   */
  @Column({
    type: 'timestamp',
    nullable: true,
    name: 'release_of_liability_accepted_at',
  })
  releaseOfLiabilityAcceptedAt!: Date | null;

  /**
   * Set only when the traveler chose to pay by payment plan. Frozen at
   * purchase like the pricing and cancellation snapshots. While it is set,
   * `totalCents` is the amount collected so far and grows as each payment in
   * `booking_installments` is charged; `tripTotalCents` here is the full price.
   */
  @Column({ type: 'jsonb', nullable: true, name: 'payment_plan' })
  paymentPlan!: BookingPaymentPlan | null;

  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
