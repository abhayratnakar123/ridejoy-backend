import { ApiProperty } from '@nestjs/swagger';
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

export class PropertyRatingDto {
  @ApiProperty({ description: 'Average published-review rating (0 when unreviewed)', example: 4.7 })
  average: number;

  @ApiProperty({ description: 'Number of published reviews', example: 12 })
  count: number;
}

export class PropertyMediaDto {
  @ApiProperty({ description: 'Media ID' })
  id: string;

  @ApiProperty({ description: 'Media type' })
  mediaType: string;

  @ApiProperty({ description: 'Media URL' })
  url: string;

  @ApiProperty({ description: 'Caption' })
  caption: string | null;

  @ApiProperty({ description: 'Alt text' })
  altText: string | null;

  @ApiProperty({ description: 'Display order' })
  displayOrder: number;

  @ApiProperty({ description: 'Is cover image' })
  isCover: boolean;

  @ApiProperty({ description: 'Is public' })
  isPublic: boolean;

  @ApiProperty({ description: 'Created at' })
  createdAt: string;
}

export class PropertyHorseProfileDto {
  @ApiProperty({ description: 'Horse capacity' })
  horseCapacity: number | null;

  @ApiProperty({ description: 'Stalls available' })
  stallsAvailable: number | null;

  @ApiProperty({ description: 'Stall type' })
  stallType: string | null;

  @ApiProperty({ description: 'Stall dimensions' })
  stallDimensions: string | null;

  @ApiProperty({ description: 'Pasture available' })
  pastureAvailable: boolean;

  @ApiProperty({ description: 'Pasture size in acres' })
  pastureSizeAcres: number | null;

  @ApiProperty({ description: 'Turnout available' })
  turnoutAvailable: boolean;

  @ApiProperty({ description: 'Turnout hours' })
  turnoutHours: string | null;

  @ApiProperty({ description: 'Riding arena' })
  ridingArena: boolean;

  @ApiProperty({ description: 'Arena type' })
  arenaType: string | null;

  @ApiProperty({ description: 'Arena dimensions' })
  arenaDimensions: string | null;

  @ApiProperty({ description: 'Arena surface' })
  arenaSurface: string[];

  @ApiProperty({ description: 'Round pen' })
  roundPen: boolean;

  @ApiProperty({ description: 'Round pen size' })
  roundPenSize: number | null;

  @ApiProperty({ description: 'Trails available' })
  trailsAvailable: boolean;

  @ApiProperty({ description: 'Trail access' })
  trailAccess: string | null;

  @ApiProperty({ description: 'Wash rack' })
  washRack: boolean;

  @ApiProperty({ description: 'Hot water in wash rack' })
  hotWaterInWashRack: boolean;

  @ApiProperty({ description: 'Tack room' })
  tackRoom: boolean;

  @ApiProperty({ description: 'Feed storage' })
  feedStorage: boolean;

  @ApiProperty({ description: 'Hay storage' })
  hayStorage: boolean;

  @ApiProperty({ description: 'Trailer parking' })
  trailerParking: boolean;

  @ApiProperty({ description: 'Trailer hookups' })
  trailerHookups: boolean;

  @ApiProperty({ description: 'Trailer hookup types' })
  trailerHookupTypes: string[];

  @ApiProperty({ description: 'Trailer size limit' })
  trailerSizeLimit: number | null;

  @ApiProperty({ description: 'Feed provided' })
  feedProvided: boolean;

  @ApiProperty({ description: 'Feed type' })
  feedType: string | null;

  @ApiProperty({ description: 'Blanketing service' })
  blanketingService: boolean;

  @ApiProperty({ description: 'Holding for farrier' })
  holdingForFarrier: boolean;

  @ApiProperty({ description: 'Holding for vet' })
  holdingForVet: boolean;

  @ApiProperty({ description: 'Overnight supervision' })
  overnightSupervision: boolean;

  @ApiProperty({ description: 'Grooming available' })
  groomingAvailable: boolean;
}

export class PropertyDetailResponseDto {
  @ApiProperty({ description: 'Property ID' })
  id: string;

  @ApiProperty({ description: 'Owner ID' })
  ownerId: string;

  @ApiProperty({ description: 'Property title' })
  title: string;

  @ApiProperty({ description: 'Property description' })
  description: string | null;

  @ApiProperty({ description: 'Street address' })
  address: string | null;

  @ApiProperty({ description: 'Address line 2' })
  addressLine2: string | null;

  @ApiProperty({ description: 'City' })
  city: string | null;

  @ApiProperty({ description: 'State' })
  state: string | null;

  @ApiProperty({ description: 'Zip code' })
  zipcode: string | null;

  @ApiProperty({ description: 'Country' })
  country: string | null;

  @ApiProperty({ description: 'Latitude' })
  latitude: number | null;

  @ApiProperty({ description: 'Longitude' })
  longitude: number | null;

  @ApiProperty({ description: 'Property type', enum: PropertyType })
  propertyType: PropertyType | null;

  @ApiProperty({ description: 'Privacy type', enum: PrivacyType })
  privacyType: PrivacyType | null;

  @ApiProperty({ description: 'Listing status', enum: ListingStatus })
  status: ListingStatus;

  @ApiProperty({ description: 'Published at' })
  publishedAt: string | null;

  @ApiProperty({
    nullable: true,
    example: '2026-09-25T14:00:00.000Z',
    description:
      'When the host accepted the Release of Liability agreement (ISO). Null = not accepted yet.',
  })
  releaseOfLiabilityAcceptedAt: string | null;

  @ApiProperty({ description: 'Guest capacity for the whole property' })
  guestCapacity: number | null;

  @ApiProperty({
    description: 'Fewest guests required to book the whole property; null = no minimum',
  })
  minGuestCapacity: number | null;

  @ApiProperty({
    description:
      'Independently bookable units (rooms / cabins / stalls). 1 = the whole place goes to one booking. Above 1, basePrice is the per-unit nightly rate.',
  })
  unitsTotal: number;

  @ApiProperty({ description: 'Max guests per unit; null = gate disabled' })
  guestsPerUnit: number | null;

  @ApiProperty({ description: 'Bedrooms' })
  bedrooms: number | null;

  @ApiProperty({ description: 'Beds' })
  beds: number | null;

  @ApiProperty({ description: 'Bathrooms' })
  bathrooms: number | null;

  @ApiProperty({ description: 'Highlight' })
  highlight: string | null;

  @ApiProperty({ description: 'Base price' })
  basePrice: number | null;

  @ApiProperty({ description: 'Currency' })
  currency: string | null;

  @ApiProperty({ description: 'Amenities (JSON)' })
  amenities: any;

  @ApiProperty({ description: 'Pricing details (JSON)' })
  pricing: any;

  @ApiProperty({ description: 'Rules (JSON)' })
  rules: any;

  @ApiProperty({
    description:
      'Payment plan setting `{ enabled, depositCents, balanceDueDays, minTripCents }`, or null',
    nullable: true,
  })
  paymentPlan: Record<string, unknown> | null;

  @ApiProperty({ description: 'Property details (JSON)' })
  details: any;

  @ApiProperty({ description: 'Listing category', enum: ListingCategory })
  listingCategory: ListingCategory | null;

  @ApiProperty({ description: 'Listing sub-type', enum: ListingSubType })
  listingSubType: ListingSubType | null;

  @ApiProperty({ description: 'Privacy mode', enum: PrivacyMode })
  privacyMode: PrivacyMode | null;

  @ApiProperty({ description: 'Parking type', enum: ParkingType })
  parkingType: ParkingType | null;

  @ApiProperty({ description: 'Availability type', enum: AvailabilityType })
  availabilityType: AvailabilityType | null;

  @ApiProperty({ description: 'Season start MM-DD (seasonal types)', example: '06-01', nullable: true })
  seasonStart: string | null;

  @ApiProperty({ description: 'Season end MM-DD (seasonal types)', example: '08-31', nullable: true })
  seasonEnd: string | null;

  @ApiProperty({ description: 'Number of rigs/trailers' })
  numberOfRigs: number | null;

  @ApiProperty({ description: 'Max trailer length in feet' })
  maxTrailerLength: number | null;

  @ApiProperty({ description: 'Number of horses allowed' })
  numberOfHorses: number | null;

  @ApiProperty({ description: 'Number of stalls' })
  numberOfStalls: number | null;

  @ApiProperty({ description: 'Number of paddocks' })
  numberOfPaddocks: number | null;

  @ApiProperty({ description: 'Whether this is a premium experience' })
  isPremiumExperience: boolean;

  @ApiProperty({ description: 'Free-text description of the horse space', nullable: true })
  horseSpace: string | null;

  @ApiProperty({ description: 'Check-in instructions (JSON)' })
  checkinInstructions: any;

  @ApiProperty({ description: 'Checkout instructions (JSON)' })
  checkoutInstructions: any;

  @ApiProperty({ description: 'Current onboarding step', example: 1 })
  currentStep: number;

  @ApiProperty({ description: 'Video reel URL', required: false })
  videoReel?: string | null;

  @ApiProperty({ description: 'Media files' })
  media: PropertyMediaDto[];

  @ApiProperty({ description: 'Horse profile' })
  horseProfile: PropertyHorseProfileDto | null;

  @ApiProperty({ description: 'Created at' })
  createdAt: string;

  @ApiProperty({ description: 'Updated at' })
  updatedAt: string;

  @ApiProperty({ description: 'Deleted at' })
  deletedAt: string | null;

  @ApiProperty({
    description: 'Published-review rating summary (present on GET by id)',
    type: PropertyRatingDto,
    required: false,
  })
  rating?: PropertyRatingDto;
}

export class PropertyListResponseDto {
  @ApiProperty({ description: 'Property ID' })
  id: string;

  @ApiProperty({ description: 'Property title' })
  title: string;

  @ApiProperty({ description: 'City' })
  city: string | null;

  @ApiProperty({ description: 'State' })
  state: string | null;

  @ApiProperty({ description: 'Listing category', enum: ListingCategory })
  listingCategory: ListingCategory | null;

  @ApiProperty({ description: 'Listing sub-type', enum: ListingSubType })
  listingSubType: ListingSubType | null;

  @ApiProperty({ description: 'Property type', enum: PropertyType })
  propertyType: PropertyType | null;

  @ApiProperty({ description: 'Listing status', enum: ListingStatus })
  status: ListingStatus;

  @ApiProperty({ description: 'Base price' })
  basePrice: number | null;

  @ApiProperty({ description: 'Guest capacity for the whole property' })
  guestCapacity: number | null;

  @ApiProperty({
    description: 'Fewest guests required to book the whole property; null = no minimum',
  })
  minGuestCapacity: number | null;

  @ApiProperty({
    description:
      'Independently bookable units (rooms / cabins / stalls). 1 = the whole place goes to one booking. Above 1, basePrice is the per-unit nightly rate.',
  })
  unitsTotal: number;

  @ApiProperty({ description: 'Max guests per unit; null = gate disabled' })
  guestsPerUnit: number | null;

  @ApiProperty({ description: 'Bedrooms' })
  bedrooms: number | null;

  @ApiProperty({ description: 'Beds' })
  beds: number | null;

  @ApiProperty({ description: 'Bathrooms' })
  bathrooms: number | null;

  @ApiProperty({ description: 'Number of horses allowed' })
  numberOfHorses: number | null;

  @ApiProperty({ description: 'Number of stalls' })
  numberOfStalls: number | null;

  @ApiProperty({ description: 'Number of paddocks' })
  numberOfPaddocks: number | null;

  @ApiProperty({ description: 'Whether this is a premium experience' })
  isPremiumExperience: boolean;

  @ApiProperty({ description: 'Free-text description of the horse space', nullable: true })
  horseSpace: string | null;

  @ApiProperty({ description: 'Cover image URL' })
  coverImage: string | null;

  @ApiProperty({ description: 'Media count' })
  mediaCount: number;

  @ApiProperty({ description: 'Media files', required: false, type: () => [PropertyMediaDto] })
  media?: PropertyMediaDto[];

  @ApiProperty({
    description: 'Published-review rating summary',
    type: PropertyRatingDto,
    required: false,
  })
  rating?: PropertyRatingDto;

  @ApiProperty({ description: 'Created at' })
  createdAt: string;

  @ApiProperty({ description: 'Updated at' })
  updatedAt: string;
}
