import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UnpublishListingDto {
  @ApiPropertyOptional({
    example: 'Closed for the winter',
    description:
      'Optional note. Becomes the cancel reason on every booking this cancels, so guests see it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UnpublishGuestDto {
  @ApiProperty() id!: string;
  @ApiProperty({ nullable: true, example: 'Jane Rider' }) name!: string | null;
  @ApiProperty({ nullable: true }) photoUrl!: string | null;
}

export class UnpublishBookingRefDto {
  @ApiProperty() bookingId!: string;
  @ApiProperty({ nullable: true, example: '2026-11-02' })
  checkInDate!: string | null;
  @ApiProperty({
    nullable: true,
    example: '2026-11-05',
    description:
      'Stored check-out. For a day-use booking this is check-in + 1 (internal form) — render `checkInDate` alone when `isDayUse` is true.',
  })
  checkOutDate!: string | null;
  @ApiProperty() isDayUse!: boolean;
  @ApiProperty({ example: 'confirmed' }) status!: string;
  @ApiProperty({ example: 'succeeded' }) paymentStatus!: string;
  @ApiProperty({ type: UnpublishGuestDto, nullable: true })
  guest!: UnpublishGuestDto | null;
  @ApiProperty({ example: 2 }) guestCount!: number;
  @ApiProperty({ example: 1 }) horseCount!: number;
  @ApiProperty({ example: 45000 }) totalCents!: number;
  @ApiProperty({
    example: 45000,
    description:
      'What the guest gets back if this booking is cancelled: the full total when paid, 0 when the payment never went through. Not refunded for in-progress stays, which are kept.',
  })
  refundCents!: number;
  @ApiProperty({ example: 'usd' }) currency!: string;
}

export class UnpublishPreviewDto {
  @ApiProperty() propertyId!: string;
  @ApiProperty({
    type: [UnpublishBookingRefDto],
    description: 'Future stays and open requests that unpublishing cancels.',
  })
  toCancel!: UnpublishBookingRefDto[];
  @ApiProperty({
    description:
      'What those cancellations refund in total — every paid booking is refunded in full.',
    example: 45000,
  })
  refundTotalCents!: number;
  @ApiProperty({
    type: [UnpublishBookingRefDto],
    description: 'Stays already under way. They are kept and run to check-out.',
  })
  inProgress!: UnpublishBookingRefDto[];
  @ApiProperty({
    type: [UnpublishBookingRefDto],
    description:
      'Unpaid cart checkouts still on their payment hold. Not cancelled here; the hold lapses on its own.',
  })
  heldInCheckout!: UnpublishBookingRefDto[];
}

export class UnpublishFailureDto {
  @ApiProperty() bookingId!: string;
  @ApiProperty() message!: string;
}

export class UnpublishCancelledDto {
  @ApiProperty() bookingId!: string;
  @ApiProperty({
    example: 'cancelled',
    description:
      '`cancelled`, or `disputed` when the Stripe refund failed and the booking was parked for manual review.',
  })
  status!: string;
  @ApiProperty() refundAmountCents!: number;
}

export class UnpublishResultDto {
  @ApiProperty() propertyId!: string;
  @ApiProperty({ example: 'inactive' }) propertyStatus!: string;
  @ApiProperty({ type: [UnpublishCancelledDto] })
  cancelled!: UnpublishCancelledDto[];
  @ApiProperty({
    type: [UnpublishFailureDto],
    description:
      'Bookings that could not be cancelled. Calling unpublish again retries them.',
  })
  failed!: UnpublishFailureDto[];
  @ApiProperty({ type: [UnpublishBookingRefDto] })
  inProgress!: UnpublishBookingRefDto[];
  @ApiProperty({ type: [UnpublishBookingRefDto] })
  heldInCheckout!: UnpublishBookingRefDto[];
}
