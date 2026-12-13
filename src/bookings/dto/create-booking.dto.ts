import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsUUID,
  IsDateString,
  IsInt,
  IsNumber,
  Min,
  Max,
  IsOptional,
  IsString,
  IsEnum,
  IsBoolean,
  IsIn,
  Length,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BookingType } from '../entities/booking.entity';

export class PriceBreakdownDto {
  // Every line item is optional — horse-only and traveler-only bookings each
  // send a different subset. Only `total_cost` is required (it's what we charge).
  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  additional_services?: number;
  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  service_fee?: number;
  @ApiPropertyOptional({ example: 325 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  night_rate?: number;
  @ApiPropertyOptional({ example: 40 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  horse_accommodation?: number;
  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cleaning_fee?: number;

  @ApiPropertyOptional({
    example: 300,
    description:
      'Everything the traveler is paying the HOST, before the RideJoy service fee: nights + cleaning + horse accommodation + add-ons. The service fee is a percentage of this, and `total_cost` must equal the two added together. Send it — without it the fee cannot be checked against the platform rate.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  sub_total?: number;
  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  taxes?: number;
  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  extra_taxes?: number;
  @ApiProperty({ example: 392 }) @IsNumber() @Min(1) total_cost!: number;
  @ApiPropertyOptional({
    example: 50,
    description: 'Non-refundable deposit amount in dollars',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  nonRefundableDeposit?: number;
}

/**
 * The address Stripe attaches to the PaymentIntent as `shipping`.
 *
 * Affirm underwrites the buyer, so it stays hidden in the Payment Sheet unless
 * the intent carries a US address. We sell stays, not shipped goods — this is
 * the traveler's own address, which is the pattern Stripe documents for
 * non-physical products.
 *
 * Every field except `line2` is required: Stripe rejects a partially filled
 * `shipping` object at PaymentIntent creation, and that failure would take down
 * card payments as collateral damage. Send the whole thing or send nothing.
 */
export class BookingShippingAddressDto {
  @ApiProperty({
    example: 'Ada Lovelace',
    description: 'Full name on the address',
  })
  @IsString()
  @Length(1, 200)
  name!: string;

  @ApiProperty({ example: '354 Oyster Point Blvd' })
  @IsString()
  @Length(1, 200)
  line1!: string;

  @ApiPropertyOptional({ example: 'Apt 4B' })
  @IsOptional()
  @IsString()
  @Length(1, 200)
  line2?: string;

  @ApiProperty({ example: 'South San Francisco' })
  @IsString()
  @Length(1, 100)
  city!: string;

  @ApiProperty({ example: 'CA', description: 'State or province' })
  @IsString()
  @Length(1, 100)
  state!: string;

  @ApiProperty({ example: '94080' })
  @IsString()
  @Length(1, 20)
  postalCode!: string;

  @ApiPropertyOptional({
    example: 'US',
    default: 'US',
    description:
      'ISO 3166-1 alpha-2. Defaults to US — Affirm is US-only, and we bill in USD.',
  })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  country?: string;
}

export class CreateBookingDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'Property ID to book',
  })
  @IsUUID()
  propertyId!: string;

  @ApiProperty({
    example: '2026-07-01',
    description: 'Check-in date (YYYY-MM-DD)',
  })
  @IsDateString()
  checkInDate!: string;

  @ApiProperty({
    example: '2026-07-05',
    description: 'Check-out date (YYYY-MM-DD)',
  })
  @IsDateString()
  checkOutDate!: string;

  @ApiPropertyOptional({ example: 2, description: 'Number of guests' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  guestCount?: number;

  @ApiPropertyOptional({
    example: '09:00',
    description:
      'Which recurring day-experience time slot (HH:MM start time) this booking is for. ' +
      'Required when the listing has slots configured under its recurring schedule; ' +
      'ignored otherwise.',
  })
  @IsOptional()
  @IsString()
  slotStartTime?: string;

  @ApiPropertyOptional({
    example: 2,
    default: 1,
    description:
      'How many units (rooms / cabins / stalls) to book. Defaults to 1. On a property with `unitsTotal` = 1 this is the whole place, which is how every booking behaved before multi-unit inventory. `basePrice` is the per-unit nightly rate, so the price breakdown should be multiplied by this.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  unitsCount?: number;

  @ApiPropertyOptional({
    enum: BookingType,
    default: BookingType.instant,
    description:
      '"instant" — charge now, confirm immediately. "request" — hold payment, host must approve by `hostResponseDeadline` (24h, or 7 / 14 / 25 days when booked 8+ / 15+ / 26+ days ahead of check-in).',
  })
  @IsOptional()
  @IsEnum(BookingType)
  bookingType?: BookingType;

  @ApiPropertyOptional({
    example: 'Arriving around 3 PM, have 2 horses',
    description: 'Optional message to host',
  })
  @IsOptional()
  @IsString()
  notes?: string;

  // Guests breakdown
  @ApiPropertyOptional({ example: 1, description: 'Number of adults' })
  @IsOptional()
  @IsInt()
  @Min(0)
  adultCount?: number;

  @ApiPropertyOptional({ example: 0, description: 'Number of children 0-2' })
  @IsOptional()
  @IsInt()
  @Min(0)
  children02Count?: number;

  @ApiPropertyOptional({ example: 0, description: 'Number of children 3-8' })
  @IsOptional()
  @IsInt()
  @Min(0)
  children38Count?: number;

  @ApiPropertyOptional({
    example: 0,
    description: 'Number of adolescents 9-17',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  adolescentsCount?: number;

  @ApiPropertyOptional({ example: 0, description: 'Number of horses' })
  @IsOptional()
  @IsInt()
  @Min(0)
  horseCount?: number;

  // Saved Horse Selection & Custom/Guest Horse details
  @ApiPropertyOptional({
    type: [String],
    example: [
      '123e4567-e89b-12d3-a456-426614174000',
      '7a4b5b4b-5bf0-408e-9d1b-6b71a5db9759',
    ],
    description:
      'Every saved horse the traveler is bringing, in the order they picked them. Each id must be one of their own saved horses. Prefer this over savedHorseId.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  savedHorseIds?: string[];

  @ApiPropertyOptional({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description:
      'Deprecated — a single saved horse id, kept so existing clients keep working. Ignored when savedHorseIds is sent; otherwise treated as a one-horse list.',
    deprecated: true,
  })
  @IsOptional()
  @IsUUID()
  savedHorseId?: string;

  @ApiPropertyOptional({ example: 0, description: 'Number of guest horses' })
  @IsOptional()
  @IsInt()
  @Min(0)
  guestHorseCount?: number;

  @ApiPropertyOptional({
    example: '2020-05-15',
    description: 'Guest horse birthday',
  })
  @IsOptional()
  @IsString()
  guestHorseBirthday?: string;

  @ApiPropertyOptional({
    example: 'Gelding',
    description: 'Guest horse gender',
  })
  @IsOptional()
  @IsString()
  guestHorseGender?: string;

  @ApiPropertyOptional({
    example: 'Quarter Horse',
    description: 'Guest horse breed',
  })
  @IsOptional()
  @IsString()
  guestHorseBreed?: string;

  // Pets
  @ApiPropertyOptional({ example: 0, description: 'Number of dogs' })
  @IsOptional()
  @IsInt()
  @Min(0)
  dogCount?: number;

  @ApiPropertyOptional({ example: 0, description: 'Number of cats' })
  @IsOptional()
  @IsInt()
  @Min(0)
  catCount?: number;

  // Pricing (provided by frontend)
  @ApiProperty({
    type: PriceBreakdownDto,
    description: 'Full price breakdown from frontend',
  })
  @ValidateNested()
  @Type(() => PriceBreakdownDto)
  price_breakdown!: PriceBreakdownDto;

  @ApiProperty({ example: 'USD', description: 'Currency code' })
  @IsString()
  currency!: string;

  // Discount
  @ApiPropertyOptional({ example: 'RIDE50', description: 'Discount code' })
  @IsOptional()
  @IsString()
  discountCode?: string;

  // Additional Services (Booleans)
  @ApiPropertyOptional({
    example: false,
    description: 'Feed / turnout service option',
  })
  @IsOptional()
  @IsBoolean()
  feedTurnoutService?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Additional hay option' })
  @IsOptional()
  @IsBoolean()
  additionalHay?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Additional bedding option',
  })
  @IsOptional()
  @IsBoolean()
  additionalBedding?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Mucking services option',
  })
  @IsOptional()
  @IsBoolean()
  muckingServices?: boolean;

  // Required Acknowledgements (Booleans)
  @ApiPropertyOptional({
    example: true,
    description: 'Acknowledgement that rig will fit',
  })
  @IsOptional()
  @IsBoolean()
  confirmRigFit?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Acknowledgement that required health certs are present',
  })
  @IsOptional()
  @IsBoolean()
  confirmHealthCertifications?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'Send true when the traveler accepts the Release of Liability agreement for this booking. The server stamps `releaseOfLiabilityAcceptedAt` with the current time. Omitted or false leaves it null.',
  })
  @IsOptional()
  @IsBoolean()
  acceptReleaseOfLiability?: boolean;

  @ApiPropertyOptional({
    enum: ['full', 'plan'],
    example: 'plan',
    description:
      '`plan` pays the host deposit + service fee now and the rest in monthly payments charged to the saved card, ' +
      'finishing before the balance due date. Only when the listing offers a plan for these dates ' +
      '(see GET /traveler/bookings/payment-plan-preview). Default `full`.',
  })
  @IsOptional()
  @IsIn(['full', 'plan'])
  paymentOption?: 'full' | 'plan';

  @ApiPropertyOptional({
    example: true,
    description:
      'Required with `paymentOption: "plan"`: the traveler agrees that the deposit is non-refundable and that their card will be charged on the scheduled dates.',
  })
  @IsOptional()
  @IsBoolean()
  acceptPaymentPlanTerms?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Option to purchase trip insurance',
  })
  @IsOptional()
  @IsBoolean()
  purchaseTripInsurance?: boolean;

  @ApiPropertyOptional({
    type: BookingShippingAddressDto,
    description:
      "Address to attach to the PaymentIntent so Affirm is offered. Optional: when omitted the traveler's stored profile address is used, and if that is incomplete the booking simply proceeds without Affirm. Never blocks the payment.",
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => BookingShippingAddressDto)
  shippingAddress?: BookingShippingAddressDto;
}
