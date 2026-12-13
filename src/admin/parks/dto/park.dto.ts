import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * Park codes an admin may pick. Lowercase slug, 3–32 chars.
 *
 * Exactly four letters is refused: that is the shape of every NPS park code,
 * and a hand-made park that happened to share one would be taken over by the
 * nightly sync.
 */
export const PARK_CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const NPS_CODE_PATTERN = /^[a-z]{4}$/;
/** Static segments under /admin/parks that a code must not shadow. */
export const RESERVED_PARK_CODES = new Set([
  'list',
  'stats',
  'search',
  'sync',
  'sync-status',
  'photos',
  'new',
]);

export class LatLngDto {
  @IsLatitude()
  lat!: number;

  @IsLongitude()
  lng!: number;
}

/** The seven-day grid NPS uses; each value is free text like "9:00AM - 5:00PM". */
export class StandardHoursDto {
  @IsOptional() @IsString() @MaxLength(64) monday?: string;
  @IsOptional() @IsString() @MaxLength(64) tuesday?: string;
  @IsOptional() @IsString() @MaxLength(64) wednesday?: string;
  @IsOptional() @IsString() @MaxLength(64) thursday?: string;
  @IsOptional() @IsString() @MaxLength(64) friday?: string;
  @IsOptional() @IsString() @MaxLength(64) saturday?: string;
  @IsOptional() @IsString() @MaxLength(64) sunday?: string;
}

export class OperatingHoursDto {
  @IsOptional() @IsString() @MaxLength(256)
  name?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => StandardHoursDto)
  standardHours?: StandardHoursDto;
}

export class FeeDto {
  @IsOptional() @IsString() @MaxLength(64)
  cost?: string;

  @IsOptional() @IsString() @MaxLength(256)
  title?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;
}

export class PhoneDto {
  @IsString() @MinLength(1) @MaxLength(64)
  phoneNumber!: string;

  @IsOptional() @IsIn(['Voice', 'Fax', 'TTY'])
  type?: 'Voice' | 'Fax' | 'TTY';

  @IsOptional() @IsString() @MaxLength(16)
  extension?: string;
}

export class EmailDto {
  @IsEmail()
  emailAddress!: string;
}

export class ContactsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PhoneDto)
  phoneNumbers?: PhoneDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => EmailDto)
  emailAddresses?: EmailDto[];
}

/** The `xl_editorial` blob the public park page reads. */
export class EditorialDto {
  @IsOptional() @IsString() @MaxLength(4000) takeaway?: string;
  @IsOptional() @IsString() @MaxLength(8000) arrival?: string;
  @IsOptional() @IsString() @MaxLength(8000) riding?: string;
  @IsOptional() @IsString() @MaxLength(8000) stay?: string;
  @IsOptional() @IsString() @MaxLength(8000) regulations?: string;
  @IsOptional() @IsString() @MaxLength(8000) planning?: string;
  @IsOptional() @IsString() @MaxLength(4000) rideableTerrain?: string;
  @IsOptional() @IsString() @MaxLength(4000) trailerParking?: string;
  @IsOptional() @IsBoolean() horsesProvided?: boolean;
  @IsOptional() @IsString() @MaxLength(256) cityArea?: string;
}

/** Every field a park edit may carry. `parkCode` is set at creation only. */
export class ParkFieldsDto {
  @IsString() @MinLength(2) @MaxLength(256)
  fullName!: string;

  @IsOptional() @IsString() @MaxLength(256)
  name?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  designation?: string | null;

  @IsOptional() @IsString() @MaxLength(20000)
  description?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @Matches(/^[A-Z]{2}$/, { each: true, message: 'states must be two-letter codes like "WI"' })
  states!: string[];

  @ValidateNested()
  @Type(() => LatLngDto)
  location!: LatLngDto;

  @IsOptional() @IsString() @MaxLength(512)
  streetAddress?: string | null;

  @IsOptional() @IsString() @MaxLength(128)
  city?: string | null;

  @IsOptional() @IsString() @MaxLength(8000)
  directionsInfo?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  directionsUrl?: string | null;

  @IsOptional() @IsString() @MaxLength(8000)
  weatherInfo?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  npsUrl?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  xlPrimaryUrl?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  xlSecondaryUrl?: string | null;

  @IsOptional() @IsBoolean()
  hasHorseActivity?: boolean;

  @IsOptional() @IsBoolean()
  hasHorseCamping?: boolean;

  /** "Published": the public site shows only approved parks with editorial. */
  @IsOptional() @IsBoolean()
  xlApproved?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => EditorialDto)
  xlEditorial?: EditorialDto | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => OperatingHoursDto)
  operatingHours?: OperatingHoursDto[] | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ContactsDto)
  contacts?: ContactsDto | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => FeeDto)
  entranceFees?: FeeDto[] | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => FeeDto)
  entrancePasses?: FeeDto[] | null;
}

export class CreateParkDto extends ParkFieldsDto {
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(PARK_CODE_PATTERN, {
    message: 'parkCode must be lowercase letters, numbers and single hyphens',
  })
  parkCode!: string;
}

export class UpdateParkDto extends PartialType(ParkFieldsDto) {}

export class UpdateParkPhotoDto {
  @IsOptional() @IsString() @MaxLength(512)
  credit?: string | null;

  @IsOptional() @IsString() @MaxLength(2000)
  caption?: string | null;

  @IsOptional() @IsString() @MaxLength(512)
  altText?: string | null;

  @IsOptional() @IsInt() @Min(0)
  sortOrder?: number;
}

export class ReorderParkPhotosDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  photoIds!: string[];
}
