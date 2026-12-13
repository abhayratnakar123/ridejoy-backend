import { ApiPropertyOptional } from '@nestjs/swagger';
import { toListingSubTypeArray } from './listing-sub-type.query';
import {
  IsOptional,
  IsString,
  IsNumber,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  Min,
  Max,
  MaxLength,
  ArrayMaxSize,
  IsDateString,
  IsUUID,
  Matches,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import {
  ListingCategory,
  ListingSubType,
  PrivacyType,
  PropertyType,
} from '../../properties/entities/property.entity';

const toStringArray = ({ value }: { value: unknown }): unknown => {
  if (Array.isArray(value)) return value as string[];
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return value;
};

const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
};

export class ListingSearchDto {
  @ApiPropertyOptional({ example: 'Bozeman', description: 'Filter by city' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({
    example: 'bozeman',
    description:
      'Search box: matches listing title or city (case-insensitive, partial)',
  })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ example: 'MT', description: 'Filter by state' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({
    example: '2026-07-01',
    description: 'Check-in date for availability check',
  })
  @IsOptional()
  @IsDateString()
  checkIn?: string;

  @ApiPropertyOptional({
    example: '2026-07-05',
    description: 'Check-out date for availability check',
  })
  @IsOptional()
  @IsDateString()
  checkOut?: string;

  @ApiPropertyOptional({ example: 50, description: 'Min price per night' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  priceMin?: number;

  @ApiPropertyOptional({ example: 500, description: 'Max price per night' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Max(100000)
  priceMax?: number;

  @ApiPropertyOptional({
    description:
      'Amenity keys to require — a listing must offer all of them. Repeat the ' +
      'param (?amenities=boxStalls&amenities=pasture) or pass a comma-separated ' +
      'list. Keys come from the listing config (e.g. boxStalls, campfireArea).',
    type: [String],
    example: ['boxStalls', 'campfireArea'],
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  @ArrayMaxSize(30)
  amenities?: string[];

  @ApiPropertyOptional({
    example: 3,
    description: 'Minimum guest capacity the listing must support',
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  guests?: number;

  @ApiPropertyOptional({
    example: 2,
    description:
      'Minimum horses the listing must accommodate. Implicitly excludes ' +
      'non-horse listings (numberOfHorses = 0 or NULL). Sent together with ' +
      'guests, a listing with no horse count (or no guest capacity) still ' +
      'matches if the capacity it does set fits.',
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  horses?: number;

  @ApiPropertyOptional({
    description:
      'Type of place — entire_place, private_room, or shared_room. Repeat the ' +
      'param or pass a comma-separated list to accept multiple.',
    enum: PrivacyType,
    isArray: true,
    example: ['entire_place'],
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(PrivacyType, { each: true })
  @ArrayMaxSize(3)
  privacyType?: PrivacyType[];

  @ApiPropertyOptional({
    description:
      'Property type — house, cabin, barn, rv_spot, etc. Repeat the param or ' +
      'pass a comma-separated list to accept multiple.',
    enum: PropertyType,
    isArray: true,
    example: ['cabin', 'barn'],
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(PropertyType, { each: true })
  @ArrayMaxSize(12)
  propertyType?: PropertyType[];

  @ApiPropertyOptional({
    description:
      'Listing category — guest_listing, horse_accommodation, combined, ' +
      'day_experience, all_inclusive. Repeat the param or pass a comma-separated list.',
    enum: ListingCategory,
    isArray: true,
    example: ['horse_accommodation', 'combined'],
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(ListingCategory, { each: true })
  @ArrayMaxSize(5)
  listingCategory?: ListingCategory[];

  @ApiPropertyOptional({
    description:
      'Listing type — entire_house, private_cabin, rv_trailer, dry_camping, ' +
      'horse_layover, single_day_experience, multi_day_experience. Repeat the ' +
      'param or pass a comma-separated list. With listingCategory=combined it ' +
      "narrows the rider's side of the stay (host must also offer stalls).",
    enum: ListingSubType,
    isArray: true,
    example: ['rv_trailer'],
  })
  @IsOptional()
  @Transform(toListingSubTypeArray)
  @IsArray()
  @IsEnum(ListingSubType, { each: true })
  @ArrayMaxSize(7)
  listingSubType?: ListingSubType[];

  @ApiPropertyOptional({ example: 2, description: 'Minimum bedrooms' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  minBedrooms?: number;

  @ApiPropertyOptional({ example: 3, description: 'Minimum beds' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  minBeds?: number;

  @ApiPropertyOptional({ example: 1.5, description: 'Minimum bathrooms' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(50)
  minBathrooms?: number;

  @ApiPropertyOptional({
    example: 4.5,
    description:
      'Minimum average rating (0–5). Listings without published reviews are ' +
      'excluded when this filter is set.',
    minimum: 0,
    maximum: 5,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(5)
  minRating?: number;

  @ApiPropertyOptional({
    description:
      'When true, only show listings that are pet-friendly and do not have ' +
      'a "no pets" rule. Accepts true/false or 1/0.',
    example: true,
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  petsAllowed?: boolean;

  @ApiPropertyOptional({
    description:
      'When true, only show listings marked as Premium experiences by an ' +
      'admin. Accepts true/false or 1/0.',
    example: true,
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  premiumOnly?: boolean;

  @ApiPropertyOptional({
    description:
      'When true, only listings where the host provides the horse ("Ride our ' +
      'horses"): amenities.horseAvailability is host_provides, host_provided ' +
      'or both, or amenities.horseProvided is true. Accepts true/false or 1/0.',
    example: true,
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  horsesProvided?: boolean;

  @ApiPropertyOptional({
    description:
      'When true, only listings tagged Big-rig friendly (room for a long rig ' +
      'to pull through or turn around): amenities.bigRigFriendly is true. ' +
      'Accepts true/false or 1/0.',
    example: true,
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  bigRig?: boolean;

  @ApiPropertyOptional({
    description:
      "Only show this host's listings (the host's user id, as `hostId` on " +
      'each listing). Used for the farm page, where a traveler picks several ' +
      'of one host’s offerings and books them together.',
    example: 'e9ff2b85-aa07-494c-a31e-4478181aeb6e',
  })
  @IsOptional()
  @IsUUID()
  hostId?: string;

  @ApiPropertyOptional({
    description:
      'Only listings in these countries (ISO 3166-1 alpha-2 codes, e.g. IE,ES). ' +
      'Repeat the param or pass a comma-separated list. Used by the rides-abroad collections.',
    type: [String],
    example: ['IE', 'ES'],
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @Matches(/^[A-Za-z]{2}$/, { each: true })
  country?: string[];

  @ApiPropertyOptional({
    example: 30.2672,
    description:
      'Search-center latitude. Must be sent together with longitude and radiusKm.',
    minimum: -90,
    maximum: 90,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({
    example: -97.7431,
    description:
      'Search-center longitude. Must be sent together with latitude and radiusKm.',
    minimum: -180,
    maximum: 180,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({
    example: 50,
    description:
      'Radius in kilometers around (latitude, longitude). When set, results are ' +
      'sorted by distance ascending instead of publishedAt. 500 or more means no ' +
      'distance cap — every listing, nearest first.',
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  radiusKm?: number;

  @ApiPropertyOptional({ example: 1, description: 'Page number', default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    example: 20,
    description: 'Items per page',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  limit?: number;
}
