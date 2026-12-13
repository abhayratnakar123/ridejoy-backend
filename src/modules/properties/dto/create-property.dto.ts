import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsBoolean,
  IsInt,
  IsIn,
  Min,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  CANCELLATION_PRESETS,
  type CancellationPreset,
} from '../../../bookings/cancellation-policy';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ListingStatus,
  PropertyType,
  PrivacyType,
  ListingCategory,
  ListingSubType,
  PrivacyMode,
  ParkingType,
  AvailabilityType,
} from '../entities/property.entity';
import { Type } from 'class-transformer';

export class CreatePropertyDto {
  @ApiProperty({ example: 'Beautiful Ranch', description: 'Property title' })
  @IsString()
  title: string;

  @ApiPropertyOptional({
    example: 'A beautiful ranch with horses',
    description: 'Property description',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    example: '123 Main St',
    description: 'Street address',
  })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: 'Apt 1', description: 'Address line 2' })
  @IsOptional()
  @IsString()
  addressLine2?: string;

  @ApiPropertyOptional({ example: 'Austin', description: 'City' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ example: 'TX', description: 'State' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({ example: '78701', description: 'Zip code' })
  @IsOptional()
  @IsString()
  zipcode?: string;

  @ApiPropertyOptional({ example: 'US', description: 'Country' })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiPropertyOptional({ example: 30.2672, description: 'Latitude' })
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional({ example: -97.7431, description: 'Longitude' })
  @IsOptional()
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional({ description: 'Property type', enum: PropertyType })
  @IsOptional()
  @IsEnum(PropertyType)
  propertyType?: PropertyType;

  @ApiPropertyOptional({ description: 'Privacy type', enum: PrivacyType })
  @IsOptional()
  @IsEnum(PrivacyType)
  privacyType?: PrivacyType;

  @ApiPropertyOptional({ description: 'Property status', enum: ListingStatus })
  @IsOptional()
  @IsEnum(ListingStatus)
  status?: ListingStatus;

  @ApiPropertyOptional({
    example: 4,
    description: 'Guest capacity for the WHOLE property (all units combined)',
  })
  @IsOptional()
  @IsNumber()
  guestCapacity?: number;

  @ApiPropertyOptional({
    example: 4,
    description:
      'Fewest guests required to book the WHOLE property. Omit — or send 0 — for no minimum.',
  })
  @IsOptional()
  @IsInt()
  // 0 means "no minimum", same convention as `guestsPerUnit`: the gate is armed
  // by `minGuestCapacity > 0`. The listing wizard sends a counter defaulting to
  // 0, and rejecting that would 400 every host who never touches the field.
  @Min(0)
  minGuestCapacity?: number;

  @ApiPropertyOptional({
    example: 10,
    default: 1,
    description:
      'How many independently bookable units (rooms / cabins / stalls) this property has. Leave at 1 to rent the whole place to one guest at a time. Above 1, `basePrice` is the PER-UNIT nightly rate and up to this many guests can book the same night.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  unitsTotal?: number;

  @ApiPropertyOptional({
    example: 2,
    description:
      'Maximum guests in a single unit. Omit — or send 0 — to leave the per-unit gate off (only the whole-property `guestCapacity` applies).',
  })
  @IsOptional()
  @IsInt()
  // 0 is accepted and means "no cap", matching how AvailabilityService reads it
  // (`guestsPerUnit > 0` is what arms the gate). The listing wizard sends this
  // as a counter defaulting to 0, and rejecting that would 400 every host who
  // never touches the field.
  @Min(0)
  guestsPerUnit?: number;

  @ApiPropertyOptional({ example: 2, description: 'Bedrooms' })
  @IsOptional()
  @IsNumber()
  bedrooms?: number;

  @ApiPropertyOptional({ example: 3, description: 'Beds' })
  @IsOptional()
  @IsNumber()
  beds?: number;

  @ApiPropertyOptional({ example: 2, description: 'Bathrooms' })
  @IsOptional()
  @IsNumber()
  bathrooms?: number;

  @ApiPropertyOptional({
    example: 'Perfect for equestrian enthusiasts',
    description: 'Highlight',
  })
  @IsOptional()
  @IsString()
  highlight?: string;

  @ApiPropertyOptional({ example: 150, description: 'Base price' })
  @IsOptional()
  @IsNumber()
  basePrice?: number;

  @ApiPropertyOptional({ example: 'USD', description: 'Currency' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({
    description: 'Amenities (JSON)',
    example: { wifi: true, kitchen: true },
  })
  @IsOptional()
  amenities?: any;

  @ApiPropertyOptional({
    description: 'Pricing details (JSON)',
    example: { cleaningFee: 50 },
  })
  @IsOptional()
  pricing?: any;

  @ApiPropertyOptional({
    description: 'Rules (JSON)',
    example: { smokingAllowed: false },
  })
  @IsOptional()
  rules?: any;

  @ApiPropertyOptional({
    enum: CANCELLATION_PRESETS,
    example: 'moderate',
    description:
      'Per-listing cancellation preset, overriding the host account default. ' +
      'Omit to keep inheriting that default — this is not the same as sending ' +
      '"flexible", which is a deliberate override.',
  })
  @IsOptional()
  @IsIn(CANCELLATION_PRESETS as unknown as string[])
  cancellationPreset?: CancellationPreset;

  @ApiPropertyOptional({
    type: () => PaymentPlanSettingsDto,
    nullable: true,
    description:
      'Let travelers pay a non-refundable deposit now and the rest monthly, finishing `balanceDueDays` before the trip. ' +
      'Send null (or enabled: false) to turn it off.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentPlanSettingsDto)
  paymentPlan?: PaymentPlanSettingsDto | null;

  @ApiPropertyOptional({
    description: 'Property details (JSON)',
    example: { propertySizeSqft: 2000 },
  })
  @IsOptional()
  details?: any;

  @ApiPropertyOptional({ description: 'Listing category', enum: ListingCategory })
  @IsOptional()
  @IsEnum(ListingCategory)
  listingCategory?: ListingCategory;

  @ApiPropertyOptional({ description: 'Listing sub-type', enum: ListingSubType })
  @IsOptional()
  @IsEnum(ListingSubType)
  listingSubType?: ListingSubType;

  @ApiPropertyOptional({ description: 'Privacy mode', enum: PrivacyMode })
  @IsOptional()
  @IsEnum(PrivacyMode)
  privacyMode?: PrivacyMode;

  @ApiPropertyOptional({ description: 'Parking type', enum: ParkingType })
  @IsOptional()
  @IsEnum(ParkingType)
  parkingType?: ParkingType;

  @ApiPropertyOptional({ description: 'Availability type', enum: AvailabilityType })
  @IsOptional()
  @IsEnum(AvailabilityType)
  availabilityType?: AvailabilityType;

  @ApiPropertyOptional({ example: '2026-06-01', description: 'Season start date (seasonal types only)' })
  @IsOptional()
  @IsString()
  seasonStart?: string;

  @ApiPropertyOptional({ example: '2026-08-31', description: 'Season end date (seasonal types only)' })
  @IsOptional()
  @IsString()
  seasonEnd?: string;

  @ApiPropertyOptional({ example: 2, description: 'Number of rigs/trailers' })
  @IsOptional()
  @IsInt()
  numberOfRigs?: number;

  @ApiPropertyOptional({ example: 35, description: 'Max trailer length in feet' })
  @IsOptional()
  @IsInt()
  maxTrailerLength?: number;

  @ApiPropertyOptional({ example: 2, description: 'Number of horses allowed' })
  @IsOptional()
  @IsInt()
  numberOfHorses?: number;

  @ApiPropertyOptional({ example: 2, description: 'Number of stalls' })
  @IsOptional()
  @IsInt()
  numberOfStalls?: number;

  @ApiPropertyOptional({ example: 0, description: 'Number of paddocks' })
  @IsOptional()
  @IsInt()
  numberOfPaddocks?: number;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Whether this listing is a premium experience',
  })
  @IsOptional()
  @IsBoolean()
  isPremiumExperience?: boolean;

  @ApiPropertyOptional({
    example: 'Two 12x12 stalls and a shared paddock',
    description: 'Free-text description of the horse space on this listing',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  horseSpace?: string;

  @ApiPropertyOptional({ description: 'Check-in instructions (JSON)' })
  @IsOptional()
  checkinInstructions?: any;

  @ApiPropertyOptional({ description: 'Checkout instructions (JSON)' })
  @IsOptional()
  checkoutInstructions?: any;

  @ApiPropertyOptional({ example: 3, description: 'Current onboarding step' })
  @IsOptional()
  @IsInt()
  currentStep?: number;

  @ApiPropertyOptional({
    example: true,
    description:
      'Send true when the host accepts the Release of Liability agreement. The server stamps `releaseOfLiabilityAcceptedAt` with the current time (first acceptance only). Sending false or omitting it never clears an earlier acceptance.',
  })
  @IsOptional()
  @IsBoolean()
  acceptReleaseOfLiability?: boolean;
}

export class PaymentPlanSettingsDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ example: 50000, description: 'Non-refundable deposit, in cents' })
  @IsInt()
  @Min(100)
  @Max(10_000_000)
  depositCents!: number;

  @ApiProperty({
    example: 60,
    description: 'The balance is due this many days before check-in (14–365)',
  })
  @IsInt()
  @Min(14)
  @Max(365)
  balanceDueDays!: number;

  @ApiPropertyOptional({
    example: 200000,
    description: 'Only offer the plan on trips of at least this many cents. 0 = any.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  minTripCents?: number;
}
