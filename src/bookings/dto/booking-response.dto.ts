import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HorseCertificateDto } from '../../common/dto/horse-certificate.dto';
import {
  BookingStatus,
  BookingType,
  CancelledBy,
  PaymentStatus,
  HostApprovalStatus,
  type CapacityOverageSnapshot,
} from '../entities/booking.entity';

/**
 * Whether the money side of a cancelled booking is finished.
 *
 * Exists because `refundAmountCents: 0` is ambiguous on its own. A booking
 * cancelled under a custom policy and one cancelled outside a strict preset's
 * window both report `status: cancelled`, `refundAmountCents: 0`,
 * `paymentStatus: succeeded` — but the first is waiting on an admin decision
 * and the second is over. Without this field the traveler cancel screen either
 * promises a refund that is not coming or denies one that is queued.
 *
 * - `pending_review` — an admin still owes a decision on this booking (its
 *   `booking_refund_adjudications` row is pending, settling, or failed).
 *   `refundAmountCents` is NOT the final answer yet; show it as undecided.
 * - `settled` — a refund was issued. `refundAmountCents` is what moved.
 * - `none` — nothing is owed and nothing is pending. Also the value on every
 *   booking that was never cancelled, and on bookings that predate this
 *   feature.
 */
export const RefundStatus = {
  pending_review: 'pending_review',
  settled: 'settled',
  none: 'none',
} as const;
export type RefundStatus = (typeof RefundStatus)[keyof typeof RefundStatus];

/**
 * Where a cancelled booking's money went, line by line.
 *
 * Every figure is in cents and they reconcile exactly:
 * `paidCents = refundedCents + depositWithheldCents + serviceFeeWithheldCents`.
 * The app should render the lines, not a single net figure — "you got $250 of
 * $325.50 back" invites a support ticket that "$50 deposit, $25.50 service fee"
 * does not.
 */
export class RefundBreakdownDto {
  @ApiProperty({ example: 32550, description: 'What the traveler paid.' })
  paidCents!: number;

  @ApiProperty({
    example: 25000,
    description:
      'Returned to the traveler. 0 while `refundStatus` is `pending_review` — no money has moved yet, which is not the same as none being owed.',
  })
  refundedCents!: number;

  @ApiProperty({
    example: 5000,
    description: "Kept by the host as their non-refundable deposit, plus anything the cancellation policy window withheld on top.",
  })
  depositWithheldCents!: number;

  @ApiProperty({
    example: 2550,
    description: "Kept by RideJoy as the traveler service fee.",
  })
  serviceFeeWithheldCents!: number;
}

export class PropertyPhotoDto {
  @ApiProperty() url!: string;
  @ApiProperty() isCover!: boolean;
  @ApiProperty() displayOrder!: number;
  @ApiProperty() mediaType!: string;
}

export class TravelerSnapshotDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional() firstName!: string | null;
  @ApiPropertyOptional() lastName!: string | null;
  @ApiPropertyOptional() preferredName!: string | null;
  @ApiPropertyOptional() profilePhotoUrl!: string | null;
  @ApiProperty() idVerified!: boolean;
  @ApiPropertyOptional() memberSince!: string | null;
  @ApiProperty({
    example: 4.7,
    description:
      'Average of published host reviews of this traveler, 1 decimal. 0 when unreviewed.',
  })
  averageRating!: number;
  @ApiProperty({ example: 12, description: 'Published host reviews of this traveler' })
  reviewCount!: number;
}

export class HostSnapshotDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional() firstName!: string | null;
  @ApiPropertyOptional() lastName!: string | null;
  @ApiPropertyOptional() preferredName!: string | null;
  @ApiPropertyOptional() profilePhotoUrl!: string | null;
  @ApiProperty() idVerified!: boolean;
  @ApiPropertyOptional() hostSince!: string | null;
  @ApiPropertyOptional({
    example: '7c9e6679-7425-40de-944b-e07fc1f99a4f',
    nullable: true,
    description:
      "The host's business profile id, returned whenever the business_profiles row " +
      'exists — ungated, unlike the listing detail and public host-profile endpoints, ' +
      'which null it out until the insurance is approved and the host ID-verified. ' +
      'So this id may belong to a business that is not publicly visible: ' +
      'GET /traveler/businesses/:id/listings can still answer 404 for it. ' +
      'Null only when the host has no business profile at all.',
  })
  businessId!: string | null;
}

/**
 * One of the guest's saved horses, resolved from `booking_horses`.
 *
 * Horses live in the untyped `traveler_profiles.horses` jsonb rather than a
 * table, so this is a snapshot read at request time, not a join. A horse the
 * traveler has since deleted is simply absent from the list — a booking's horse
 * references can outlive the horses they point at.
 */
export class HorseSnapshotDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional() name!: string | null;
  @ApiPropertyOptional() breed!: string | null;
  @ApiPropertyOptional({
    description: 'Free-text breed, set when breed is "Other"',
  })
  breedOther!: string | null;
  @ApiPropertyOptional() gender!: string | null;
  @ApiPropertyOptional() size!: string | null;
  @ApiPropertyOptional({
    description:
      'Birthday as the app captured it — a display label, not a date',
  })
  birthdayLabel!: string | null;
  @ApiPropertyOptional() photoUri!: string | null;
  @ApiPropertyOptional({
    description: 'True when the traveler marked the horse as passed away',
  })
  foreverLoved!: boolean | null;

  @ApiProperty({
    type: [HorseCertificateDto],
    description:
      'Documents attached to the horse — Coggins, vaccination records, and anything else. Always present; empty when the horse has none.',
  })
  certificates!: HorseCertificateDto[];
}

export class PropertySnapshotDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional() address!: string | null;
  @ApiPropertyOptional() city!: string | null;
  @ApiPropertyOptional() state!: string | null;
  @ApiPropertyOptional() zipcode!: string | null;
  @ApiPropertyOptional() country!: string | null;
  @ApiPropertyOptional() latitude!: number | null;
  @ApiPropertyOptional() longitude!: number | null;
  @ApiPropertyOptional() propertyType!: string | null;
  @ApiProperty({ type: [PropertyPhotoDto] }) photos!: PropertyPhotoDto[];
}

export class BookingPricingDto {
  @ApiProperty({
    example: 40000,
    description: 'Base amount in cents (nights × price)',
  })
  baseAmountCents!: number;

  @ApiProperty({ example: 4000, description: 'Service fee in cents (10%)' })
  serviceFeesCents!: number;

  @ApiProperty({ example: 44000, description: 'Total amount in cents' })
  totalCents!: number;

  @ApiProperty({ example: 'usd' })
  currency!: string;

  @ApiProperty({
    example: 4,
    description: 'Number of nights. 0 on a day-use booking.',
  })
  nights!: number;

  @ApiProperty({
    example: 4,
    description:
      'Days the booking occupies. Equals `nights` on a stay, 1 on a single-day experience, and the real span (e.g. 3) on a multi-day experience — show this one for a day experience.',
  })
  days!: number;

  @ApiProperty({
    example: 100,
    description:
      'Rate for one unit of stay — a night, or on a day experience the whole day (already multiplied by the party for per-person pricing).',
  })
  pricePerNight!: number;
}

export class BookingResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() propertyId!: string | null;
  @ApiProperty() hostId!: string | null;
  @ApiPropertyOptional({
    example: '7c9e6679-7425-40de-944b-e07fc1f99a4f',
    nullable: true,
    description:
      'Mirror of `host.businessId`, placed next to `hostId` so the shape matches the ' +
      'listing endpoints. Ungated — see `host.businessId`. Null when the host has no ' +
      'business profile, or when no host snapshot was resolved (host-facing and ' +
      'cart-checkout responses).',
  })
  businessId!: string | null;
  @ApiProperty() listingId!: string | null;
  @ApiProperty() travelerId!: string;
  @ApiPropertyOptional({
    nullable: true,
    description:
      'Cart checkout this booking was paid in, when several listings from the same host were booked with one payment. Null for a single booking. Bookings sharing a value belong to the same trip.',
  })
  bookingGroupId!: string | null;
  @ApiProperty({ enum: BookingStatus }) status!: BookingStatus;
  @ApiProperty({ enum: BookingType }) bookingType!: BookingType;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Present only when this booking was converted from instant to a request ' +
      'because the party exceeds a maximum the host set. Whenever it is ' +
      'non-null, `bookingType` is "request" and `hostApprovalStatus` is ' +
      '"pending". Show `summary` on the host approval screen — approving ' +
      'without it means agreeing to a guest count the host cannot see is over ' +
      'their own limit. Null on every ordinary booking.',
    example: {
      breaches: [{ gate: 'guests', limit: 4, requested: 6 }],
      summary: 'Party of 6 — your maximum is 4 guests',
      convertedAt: '2026-09-17T10:35:44.347Z',
    },
  })
  capacityOverage!: CapacityOverageSnapshot | null;
  @ApiProperty({ enum: PaymentStatus }) paymentStatus!: PaymentStatus;
  @ApiProperty({ enum: HostApprovalStatus })
  hostApprovalStatus!: HostApprovalStatus;
  @ApiProperty() checkInDate!: string | null;
  @ApiProperty() checkOutDate!: string | null;
  @ApiProperty({
    example: false,
    description:
      'True when the traveler booked a single date on a day-experience listing. `checkOutDate` then equals `checkInDate` — render it as one day, not a stay.',
  })
  isDayUse!: boolean;
  @ApiPropertyOptional({
    nullable: true,
    example: '09:00',
    description:
      'The recurring day-experience time slot (HH:MM start) this booking claimed. Null unless the listing has slots configured.',
  })
  slotStartTime!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    example: '11:00',
    description: 'End time (HH:MM) of the slot above. Null unless slotStartTime is set.',
  })
  slotEndTime!: string | null;
  @ApiProperty() guestCount!: number;
  @ApiProperty({
    description:
      'Units (rooms / cabins / stalls) this booking occupies. 1 on a single-unit property, which is the whole place.',
  })
  unitsCount!: number;
  /**
   * On a payment-plan booking this is what has been collected so far — the
   * full price is `paymentPlan.tripTotalCents`.
   */
  @ApiProperty() totalCents!: number;

  @ApiPropertyOptional({
    description:
      'Set when the traveler is paying by payment plan. The schedule itself is at GET /traveler/bookings/:id/payment-plan.',
    example: {
      tripTotalCents: 543500,
      firstChargeCents: 75881,
      hostDepositCents: 50000,
      balanceDueDate: '2027-05-21',
    },
  })
  paymentPlan?: {
    tripTotalCents: number;
    firstChargeCents: number;
    hostDepositCents: number;
    balanceDueDate: string;
  } | null;
  @ApiProperty() baseAmountCents!: number;
  @ApiProperty() serviceFeesCents!: number;
  @ApiProperty() currency!: string;
  @ApiPropertyOptional() notes!: string | null;

  // Guests breakdown
  @ApiProperty() adultCount!: number;
  @ApiProperty() children02Count!: number;
  @ApiProperty() children38Count!: number;
  @ApiProperty() adolescentsCount!: number;
  @ApiProperty() horseCount!: number;

  // Saved Horse Selection & Custom/Guest Horse details
  @ApiProperty({
    type: [String],
    description:
      'Every saved horse on the booking, in the order the traveler picked them. Empty when none were named.',
  })
  savedHorseIds!: string[];

  @ApiProperty({
    type: [HorseSnapshotDto],
    description:
      'The saved horses behind savedHorseIds, resolved for host-facing responses. Empty on traveler-facing reads (the traveler already has their own horses) and for horses since deleted from the profile.',
  })
  horses!: HorseSnapshotDto[];

  @ApiPropertyOptional({
    description:
      'Deprecated — the first entry of savedHorseIds. Kept so existing clients keep working.',
    deprecated: true,
  })
  savedHorseId!: string | null;

  @ApiPropertyOptional({
    type: HorseSnapshotDto,
    nullable: true,
    deprecated: true,
    description:
      'Deprecated — the first entry of horses. Read `horses` instead; a booking can carry several.',
  })
  horse!: HorseSnapshotDto | null;
  @ApiProperty() guestHorseCount!: number;
  @ApiPropertyOptional() guestHorseBirthday!: string | null;
  @ApiPropertyOptional() guestHorseGender!: string | null;
  @ApiPropertyOptional() guestHorseBreed!: string | null;

  // Pets
  @ApiProperty() dogCount!: number;
  @ApiProperty() catCount!: number;

  // Discount
  @ApiPropertyOptional() discountCode!: string | null;

  // Additional Services (Booleans)
  @ApiProperty() feedTurnoutService!: boolean;
  @ApiProperty() additionalHay!: boolean;
  @ApiProperty() additionalBedding!: boolean;
  @ApiProperty() muckingServices!: boolean;

  // Required Acknowledgements (Booleans)
  @ApiProperty() confirmRigFit!: boolean;
  @ApiProperty() confirmHealthCertifications!: boolean;
  @ApiProperty() purchaseTripInsurance!: boolean;

  @ApiPropertyOptional({
    description:
      'Stripe clientSecret — use this with Stripe.js to confirm payment. Only present immediately after booking creation.',
  })
  stripeClientSecret!: string | null;

  @ApiPropertyOptional() stripePaymentIntentId!: string | null;
  @ApiPropertyOptional({
    description:
      'When the temporary hold on these dates expires (ISO). Present while the booking is a pending checkout — use it to drive a countdown. The dates free up for others once this passes.',
  })
  holdExpiresAt!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    example: '2026-09-25T14:00:00.000Z',
    description:
      'Request bookings only (ISO): the host must approve or decline by this time, ' +
      'or the request is cancelled and fully refunded. 24h, 7, 14 or 25 days after ' +
      'payment, depending on how far ahead of check-in it was booked (8+ days → 7, ' +
      '15+ → 14, 26+ → 25). Null on instant bookings and before payment.',
  })
  hostResponseDeadline!: string | null;
  @ApiProperty({
    nullable: true,
    example: '2026-09-25T14:00:00.000Z',
    description:
      'When the traveler accepted the Release of Liability agreement for this booking (ISO). Null = not accepted.',
  })
  releaseOfLiabilityAcceptedAt!: string | null;
  @ApiProperty({
    description:
      'Amount actually refunded in cents (0 = no refund). Read together with ' +
      '`refundStatus`: while that is `pending_review` this is 0 because no money ' +
      'has moved yet, not because none is owed.',
  })
  refundAmountCents!: number;

  @ApiProperty({
    enum: RefundStatus,
    description:
      'Whether the refund on this booking is finished. `pending_review` means an ' +
      'admin still has to decide the amount (custom cancellation policy) — do not ' +
      'tell the traveler there is no refund. `settled` means money was returned. ' +
      '`none` means nothing is owed, including on bookings that were never ' +
      'cancelled.',
  })
  refundStatus!: RefundStatus;
  @ApiPropertyOptional() confirmedAt!: string | null;
  @ApiPropertyOptional() cancelledAt!: string | null;
  @ApiPropertyOptional() cancelReason!: string | null;
  @ApiPropertyOptional({
    enum: CancelledBy,
    nullable: true,
    description:
      'Who ended the booking. Only a traveler cancellation ever withholds money — every other party cancelling is a full refund.',
  })
  cancelledBy!: CancelledBy | null;
  @ApiProperty({
    example: 5000,
    description:
      "The host's share of what was withheld, in cents, before the host service fee. Non-zero only when the traveler backed out of a booking the host had committed to.",
  })
  hostRetainedCents!: number;
  @ApiProperty({
    example: 2550,
    description: "RideJoy's share of what was withheld, in cents.",
  })
  platformRetainedCents!: number;
  @ApiPropertyOptional({
    type: RefundBreakdownDto,
    nullable: true,
    description:
      'Line-by-line account of a cancellation, or null while the booking is live. Show these lines rather than a single refund figure — a traveler who sees only the net cannot tell a deposit from a service fee.',
  })
  refundBreakdown!: RefundBreakdownDto | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;

  @ApiProperty({
    description:
      'True when the traveler has already left a review for this booking. ' +
      'Only populated on the traveler’s own booking endpoints; false elsewhere.',
  })
  hasReviewed!: boolean;

  @ApiPropertyOptional({
    description: 'Full price breakdown as provided by frontend',
  })
  priceBreakdown!: Record<string, number> | null;

  @ApiPropertyOptional({ description: 'Pricing breakdown' })
  pricing?: BookingPricingDto;

  @ApiPropertyOptional({
    description: 'Property details including photos and location',
    type: PropertySnapshotDto,
  })
  property?: PropertySnapshotDto | null;

  @ApiPropertyOptional({
    description: 'Host public details',
    type: HostSnapshotDto,
  })
  host?: HostSnapshotDto | null;

  @ApiPropertyOptional({
    description: 'Traveler details',
    type: TravelerSnapshotDto,
  })
  traveler?: TravelerSnapshotDto | null;
}
