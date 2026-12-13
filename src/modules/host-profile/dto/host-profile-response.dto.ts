import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AddressDto {
  @ApiPropertyOptional({ example: '123 Main St' })
  street1!: string | null;

  @ApiPropertyOptional({ example: 'Apt 4B' })
  street2!: string | null;

  @ApiPropertyOptional({ example: 'San Francisco' })
  city!: string | null;

  @ApiPropertyOptional({ example: 'CA' })
  state!: string | null;

  @ApiPropertyOptional({ example: '94102' })
  zipcode!: string | null;

  @ApiPropertyOptional({ example: 37.7749 })
  latitude!: number | null;

  @ApiPropertyOptional({ example: -122.4194 })
  longitude!: number | null;
}

export class AgreementsDto {
  @ApiProperty({
    description: 'Terms of service agreement',
    example: {
      accepted: true,
      version: '2026-04-01',
      acceptedAt: '2026-04-23T12:00:00Z',
    },
  })
  terms!: {
    accepted: boolean;
    version: string | null;
    acceptedAt: string | null;
  };

  @ApiProperty({
    description: 'Privacy policy agreement',
    example: {
      accepted: true,
      version: '2026-04-01',
      acceptedAt: '2026-04-23T12:00:00Z',
    },
  })
  privacy!: {
    accepted: boolean;
    version: string | null;
    acceptedAt: string | null;
  };

  @ApiProperty({
    description: 'Background check consent',
    example: { consented: true, consentedAt: '2026-04-23T12:00:00Z' },
  })
  backgroundCheck!: {
    consented: boolean;
    consentedAt: string | null;
  };
}

export class InsuranceDto {
  @ApiPropertyOptional({ example: true })
  hasOwnInsurance!: boolean | null;

  @ApiPropertyOptional({
    example: 'https://res.cloudinary.com/.../insurance.jpg',
    description: 'URL of the uploaded insurance document',
  })
  documentUrl!: string | null;

  @ApiPropertyOptional({ example: 'Acme Mutual' })
  company!: string | null;

  @ApiPropertyOptional({ example: 'POL-123456' })
  policyNumber!: string | null;

  @ApiProperty({
    enum: ['pending', 'approved', 'rejected'],
    example: 'pending',
    description: 'Admin review state of the insurance document',
  })
  verificationStatus!: 'pending' | 'approved' | 'rejected';

  @ApiPropertyOptional({
    example: 'Document expired',
    description: 'Reason provided by admin when rejected',
  })
  rejectionReason!: string | null;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  verifiedAt!: string | null;
}

/** Insurance as travelers see it: whether it's there and verified, nothing else. */
export class PublicInsuranceDto {
  @ApiPropertyOptional({ example: true, nullable: true })
  hasOwnInsurance!: boolean | null;

  @ApiPropertyOptional({ example: 'approved' })
  verificationStatus!: string | null;
}

/**
 * What a traveler may see about a host's business. Contact details, street
 * address, exact coordinates, licence and insurance paperwork stay private —
 * travelers reach hosts through in-app messaging.
 */
export class PublicBusinessProfileDto {
  // Business identity
  @ApiPropertyOptional({ example: 'Sunrise Stables LLC' })
  businessName!: string | null;

  @ApiPropertyOptional({ example: 'Austin' })
  businessCity!: string | null;

  @ApiPropertyOptional({ example: 'TX' })
  businessState!: string | null;

  // Service offerings
  @ApiProperty({ example: true })
  offersOvernightBoarding!: boolean;

  @ApiProperty({ example: false })
  offersHumanLodging!: boolean;

  @ApiProperty({ example: true })
  offersHaulInSpot!: boolean;

  @ApiProperty({ example: false })
  offersLayover!: boolean;

  @ApiProperty({ example: false })
  offersGuidedOvernight!: boolean;

  @ApiProperty({ example: false })
  offersGuidedDayOnly!: boolean;

  // Accommodation types
  @ApiProperty({ example: true })
  rvHookups!: boolean;

  @ApiProperty({ example: false })
  dryRvParking!: boolean;

  @ApiProperty({ example: false })
  boondocking!: boolean;

  @ApiProperty({ example: false })
  noHumanLodging!: boolean;

  @ApiPropertyOptional({ example: 'Tent camping available' })
  otherAccommodations!: string | null;

  // Amenities
  @ApiProperty({ example: true })
  feedAndWatering!: boolean;

  @ApiProperty({ example: false })
  additionalBedding!: boolean;

  @ApiProperty({ example: true })
  sharedUseSpaces!: boolean;

  @ApiProperty({ example: true })
  securitySystems!: boolean;

  @ApiProperty({ example: true })
  ridingAreas!: boolean;

  @ApiProperty({ example: ['trail riding', 'arena'], isArray: true })
  ridingOpportunities!: string[];

  // Insurance
  @ApiPropertyOptional({ example: true })
  hasOwnInsurance!: boolean | null;

  @ApiPropertyOptional({ type: PublicInsuranceDto, nullable: true })
  insurance!: PublicInsuranceDto | null;

  // Capacity
  @ApiPropertyOptional({ example: 10 })
  maxGuests!: number | null;

  @ApiPropertyOptional({ example: 20 })
  maxHorses!: number | null;

  @ApiPropertyOptional({ example: '40ft' })
  maxTrailerSize!: string | null;
}

/** One rung of a custom cancellation ladder. */
export class CancellationTierViewDto {
  @ApiProperty({
    example: 14,
    description: 'Days before check-in this rung starts applying.',
  })
  daysBefore!: number;

  @ApiProperty({
    example: 100,
    description: 'Percent of the booking total refunded at this rung.',
  })
  refundPercent!: number;
}

/** One submitted version of a custom policy, with its review state. */
export class CancellationPolicyDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 2 }) version!: number;
  @ApiProperty({ enum: ['pending', 'approved', 'rejected', 'superseded'] })
  status!: string;
  @ApiProperty({ type: [CancellationTierViewDto] })
  tiers!: { daysBefore: number; refundPercent: number }[];
  @ApiPropertyOptional() notes!: string | null;
  @ApiProperty({ example: 5000 }) nonRefundableDepositCents!: number;
  @ApiPropertyOptional() submittedAt!: string | null;
  @ApiPropertyOptional() reviewedAt!: string | null;
  @ApiPropertyOptional() rejectionReason!: string | null;
}

/**
 * The host's account-wide cancellation default, as the host sees it.
 *
 * `preset` is always meaningful — it is what applies while a custom ladder is
 * pending review, and what applies again if one is rejected.
 */
export class HostCancellationPolicyDto {
  @ApiProperty({ enum: ['custom', 'preset'] })
  mode!: 'custom' | 'preset';

  @ApiProperty({
    example: 'moderate',
    enum: ['flexible', 'moderate', 'strict'],
  })
  preset!: string;

  @ApiPropertyOptional({
    type: CancellationPolicyDto,
    nullable: true,
    description: 'The approved ladder in force, if any.',
  })
  active!: CancellationPolicyDto | null;

  @ApiPropertyOptional({
    type: CancellationPolicyDto,
    nullable: true,
    description: 'A submission still awaiting admin review.',
  })
  pending!: CancellationPolicyDto | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Why the most recent submission was rejected, if one was.',
  })
  rejectionReason!: string | null;
}

/** The same policy as a traveler sees it: approved terms, nothing in progress. */
export class PublicCancellationPolicyDto {
  @ApiProperty({ enum: ['custom', 'preset'] })
  mode!: 'custom' | 'preset';

  @ApiProperty({ example: 'moderate' })
  preset!: string;

  @ApiPropertyOptional({ type: [CancellationTierViewDto], nullable: true })
  tiers!: { daysBefore: number; refundPercent: number }[] | null;

  @ApiPropertyOptional({ nullable: true })
  notes!: string | null;

  @ApiProperty({ example: 5000 })
  nonRefundableDepositCents!: number;
}

export class PublicHostProfileDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiPropertyOptional({ example: 'John' })
  firstName!: string | null;

  @ApiPropertyOptional({ example: 'Doe' })
  lastName!: string | null;

  @ApiPropertyOptional({ example: 'Johnny' })
  preferredName!: string | null;

  @ApiPropertyOptional({ example: 'https://example.com/profile.jpg' })
  profilePhotoUrl!: string | null;

  @ApiProperty({
    example: true,
    description: 'Whether the host has been ID verified',
  })
  idVerified!: boolean;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  hostSince!: string | null;

  @ApiProperty({
    example: 'individual',
    enum: ['individual', 'business', 'non_profit'],
  })
  hostType!: string | null;

  @ApiProperty({
    example: true,
    description:
      'Whether the host is available to message today. True unless they switched themselves off for the day.',
  })
  availableToMessageToday!: boolean;

  @ApiProperty({
    example: true,
    description:
      'Whether the host has Stripe payouts active (stripeConnectStatus = "enabled"). ' +
      'Informational only: listings stay visible and bookable either way.',
  })
  payoutsEnabled!: boolean;

  @ApiPropertyOptional({
    example: '7c9e6679-7425-40de-944b-e07fc1f99a4f',
    nullable: true,
    description:
      'Business profile id — pass to GET /traveler/businesses/:id/listings. ' +
      'Returned whenever the business profile row exists. Null only when the ' +
      'host has no business profile.',
  })
  businessId!: string | null;

  @ApiPropertyOptional({ type: PublicBusinessProfileDto, nullable: true })
  businessProfile!: PublicBusinessProfileDto | null;

  @ApiProperty({
    type: PublicCancellationPolicyDto,
    description:
      "This host's cancellation terms as a traveler sees them — the approved " +
      'ladder or the RideJoy preset. A pending submission and any rejection ' +
      'reason are deliberately absent.',
  })
  cancellationPolicy!: PublicCancellationPolicyDto;
}

export class HostProfileResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'john.doe@example.com' })
  email!: string;

  @ApiProperty({ example: '+14155551234' })
  phone!: string;

  @ApiPropertyOptional({ example: 'John' })
  firstName!: string | null;

  @ApiPropertyOptional({ example: 'Doe' })
  lastName!: string | null;

  @ApiPropertyOptional({ example: 'Johnny' })
  preferredName!: string | null;

  @ApiPropertyOptional({ example: 'https://example.com/profile.jpg' })
  profilePhotoUrl!: string | null;

  @ApiProperty({ type: AddressDto })
  address!: AddressDto;

  @ApiProperty({
    description: 'Whether ID documents have been uploaded',
    example: true,
  })
  idDocumentsUploaded!: boolean;

  @ApiProperty({ example: false })
  idVerified!: boolean;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  idDocumentsUploadedAt!: string | null;

  @ApiPropertyOptional({ example: '123456789' })
  idNumber!: string | null;

  @ApiPropertyOptional({ example: 'passport' })
  idType!: string | null;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  hostSince!: string | null;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  hostProfileCompletedAt!: string | null;

  @ApiPropertyOptional({
    example: '7c9e6679-7425-40de-944b-e07fc1f99a4f',
    nullable: true,
    description:
      "The host's own business profile id (null when none exists yet). Unlike the public profile, " +
      'this is not gated on verification.',
  })
  businessId!: string | null;

  @ApiProperty({ type: AgreementsDto })
  agreements!: AgreementsDto;

  @ApiPropertyOptional({ type: InsuranceDto })
  insurance!: InsuranceDto | null;

  @ApiProperty({
    type: HostCancellationPolicyDto,
    description:
      'The account-wide default every new listing freezes at creation. Shows ' +
      'review state, including why a submission was rejected.',
  })
  cancellationPolicy!: HostCancellationPolicyDto;
}
