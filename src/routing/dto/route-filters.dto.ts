import { ApiPropertyOptional } from '@nestjs/swagger';
import { toListingSubTypeArray } from '../../modules/traveler-listings/dto/listing-sub-type.query';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ListingCategory,
  ListingSubType,
  PrivacyType,
  PropertyType,
} from '../../modules/properties/entities/property.entity';

/** Accepts `["a","b"]`, `"a,b"` or `"a"` and yields a trimmed string array. */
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

/**
 * Reads the raw body value, not the post-conversion one: with implicit
 * conversion on, the string "false" has already become `true` by the time a
 * transform sees `value`.
 */
const toBoolean = ({
  obj,
  key,
}: {
  obj: Record<string, unknown>;
  key: string;
}): unknown => {
  const raw = obj[key];
  if (raw === 'true' || raw === '1' || raw === 1) return true;
  if (raw === 'false' || raw === '0' || raw === 0) return false;
  return raw;
};

/**
 * Every filter the app already has — the park list filters (`GET /parks`) and
 * the listing search filters (`GET /traveler/listings`) — so one request body
 * can be sent to both route endpoints for the same trip.
 *
 * Each endpoint applies the filters that describe what it returns and ignores
 * the rest: `/parks/route` uses the park filters, `/traveler/listings/route`
 * the listing filters. `state` is the one shared filter and applies to both.
 *
 * Names match the existing endpoints so a client can reuse its filter state:
 * park filters are snake_case, listing filters camelCase.
 *
 * Deliberately left out: the geo-radius filters (`near_lat`/`latitude`/…) —
 * the route and `buffer_miles` are the geography here — and paging/sorting,
 * because a route response is a single ordered list capped server-side.
 */
export class RouteFiltersDto {
  // ── Shared ──────────────────────────────────────────────────────────────
  @ApiPropertyOptional({
    type: [String],
    example: ['MT', 'Wyoming'],
    description:
      'States to keep, as codes ("WY") or full names ("Wyoming"), case-insensitive. ' +
      'Array or comma-separated string. Applies to both parks and listings.',
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(60)
  state?: string[];

  // ── Park filters (parks/route) ──────────────────────────────────────────
  @ApiPropertyOptional({
    example: 'yellowstone',
    description:
      'Search box. Parks: park name or address. Fairgrounds: name or city. Listings: title or city.',
  })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Parks: filter by horse camping availability',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  has_horse_camping?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Parks: filter by horse-friendly trails',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  has_horse_trails?: boolean;

  @ApiPropertyOptional({
    example: 10,
    description:
      'Parks: minimum rideable terrain in miles (only parks with miles-based terrain data)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  min_rideable_miles?: number;

  @ApiPropertyOptional({
    example: 30,
    description:
      'Parks: maximum rideable terrain in miles (only parks with miles-based terrain data)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  max_rideable_miles?: number;

  // ── Listing filters (traveler/listings/route) ───────────────────────────
  @ApiPropertyOptional({ example: 'Bozeman', description: 'Listings: city' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({
    example: '2026-07-01',
    description: 'Listings: check-in date (send with checkOut)',
  })
  @IsOptional()
  @IsDateString()
  checkIn?: string;

  @ApiPropertyOptional({
    example: '2026-07-05',
    description: 'Listings: check-out date (send with checkIn)',
  })
  @IsOptional()
  @IsDateString()
  checkOut?: string;

  @ApiPropertyOptional({
    example: 50,
    description: 'Listings: min price per night',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  priceMin?: number;

  @ApiPropertyOptional({
    example: 500,
    description: 'Listings: max price per night',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Max(100000)
  priceMax?: number;

  @ApiPropertyOptional({
    type: [String],
    example: ['boxStalls', 'campfireArea'],
    description: 'Listings: amenity keys — a listing must offer all of them',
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
    minimum: 1,
    description: 'Listings: minimum guest capacity',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  guests?: number;

  @ApiPropertyOptional({
    example: 2,
    minimum: 1,
    description:
      'Listings: minimum horses accommodated (excludes non-horse listings). ' +
      'Sent together with guests, a listing with no horse count (or no guest ' +
      'capacity) still matches if the capacity it does set fits.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  horses?: number;

  @ApiPropertyOptional({
    enum: PrivacyType,
    isArray: true,
    example: ['entire_place'],
    description: 'Listings: entire_place, private_room, shared_room',
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(PrivacyType, { each: true })
  @ArrayMaxSize(3)
  privacyType?: PrivacyType[];

  @ApiPropertyOptional({
    enum: PropertyType,
    isArray: true,
    example: ['cabin', 'barn'],
    description: 'Listings: property type — house, cabin, barn, rv_spot, …',
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsArray()
  @IsEnum(PropertyType, { each: true })
  @ArrayMaxSize(12)
  propertyType?: PropertyType[];

  @ApiPropertyOptional({
    enum: ListingCategory,
    isArray: true,
    example: ['horse_accommodation', 'combined'],
    description: 'Listings: listing category',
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

  @ApiPropertyOptional({ example: 2, description: 'Listings: min bedrooms' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  minBedrooms?: number;

  @ApiPropertyOptional({ example: 3, description: 'Listings: min beds' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  minBeds?: number;

  @ApiPropertyOptional({ example: 1.5, description: 'Listings: min bathrooms' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(50)
  minBathrooms?: number;

  @ApiPropertyOptional({
    example: 4.5,
    minimum: 0,
    maximum: 5,
    description:
      'Listings: minimum average rating (0–5); unreviewed listings are excluded',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(5)
  minRating?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Listings: only pet-friendly listings with no "no pets" rule',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  petsAllowed?: boolean;
}
