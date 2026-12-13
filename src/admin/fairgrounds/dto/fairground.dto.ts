import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { LatLngDto } from '../../parks/dto/park.dto';
import { ARENA_KINDS, type ArenaKind } from '../../../fairgrounds/entities/fairground-arena.entity';

export const FAIRGROUND_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Static segments under /admin/fairgrounds a slug must not shadow. */
export const RESERVED_FAIRGROUND_SLUGS = new Set(['list', 'stats', 'import', 'new', 'photos']);

/** Everything an admin edit may carry. `slug` is set at creation only. */
export class FairgroundFieldsDto {
  @IsString() @MinLength(2) @MaxLength(256)
  name!: string;

  @IsOptional() @IsString() @MaxLength(20000)
  description?: string | null;

  @IsOptional() @IsString() @MaxLength(512)
  streetAddress?: string | null;

  @IsOptional() @IsString() @MaxLength(128)
  city?: string | null;

  @IsOptional() @IsString() @MaxLength(128)
  county?: string | null;

  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'state must be a two-letter code like "WI"' })
  state!: string;

  @IsOptional() @IsString() @MaxLength(10)
  zip?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => LatLngDto)
  location?: LatLngDto | null;

  @IsOptional() @IsString() @MaxLength(2048)
  websiteUrl?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  phone?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  facebookUrl?: string | null;

  @IsOptional() @IsEmail()
  email?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  bookingUrl?: string | null;

  @IsOptional() @IsString() @MaxLength(256)
  bookingContact?: string | null;

  @IsOptional() @IsString() @MaxLength(4000)
  officeHours?: string | null;

  @IsOptional() @IsBoolean()
  isStateFair?: boolean;

  /** Shown on the public site. */
  @IsOptional() @IsBoolean()
  published?: boolean;
}

export class CreateFairgroundDto extends FairgroundFieldsDto {
  @IsString()
  @Length(3, 64)
  @Matches(FAIRGROUND_SLUG_PATTERN, {
    message: 'slug must be lowercase letters, numbers and single hyphens',
  })
  slug!: string;
}

export class UpdateFairgroundDto extends PartialType(FairgroundFieldsDto) {}

export class AdminFairgroundsListQueryDto {
  @IsOptional() @IsString()
  q?: string;

  @IsOptional() @Matches(/^[A-Z]{2}$/)
  state?: string;

  @IsOptional()
  @IsIn(['published', 'hidden', 'archived', 'osm', 'state_fair', 'manual', 'spreadsheet'])
  status?: 'published' | 'hidden' | 'archived' | 'osm' | 'state_fair' | 'manual' | 'spreadsheet';

  @IsOptional() @IsString()
  cursor?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60)
  limit?: number = 24;
}

export class UpdateFairgroundPhotoDto {
  @IsOptional() @IsString() @MaxLength(512)
  credit?: string | null;

  @IsOptional() @IsString() @MaxLength(2000)
  caption?: string | null;

  @IsOptional() @IsString() @MaxLength(512)
  altText?: string | null;
}

export class ReorderFairgroundPhotosDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  photoIds!: string[];
}

export class ArenaDto {
  @IsString() @MinLength(2) @MaxLength(256)
  name!: string;

  @IsIn(ARENA_KINDS)
  kind!: ArenaKind;

  @IsOptional() @IsInt() @Min(1) @Max(5000)
  lengthFt?: number | null;

  @IsOptional() @IsInt() @Min(1) @Max(5000)
  widthFt?: number | null;

  @IsOptional() @IsString() @MaxLength(128)
  footing?: string | null;

  @IsOptional() @IsBoolean()
  lighted?: boolean;

  @IsOptional() @IsInt() @Min(0) @Max(200000)
  seating?: number | null;

  @IsOptional() @IsString() @MaxLength(4000)
  notes?: string | null;

  @IsOptional() @IsInt() @Min(0)
  sortOrder?: number;
}

export class UpdateArenaDto extends PartialType(ArenaDto) {}

export class EventDto {
  @IsString() @MinLength(2) @MaxLength(256)
  name!: string;

  @IsDateString({ strict: true })
  startsOn!: string;

  @IsDateString({ strict: true })
  endsOn!: string;

  @IsOptional() @IsString() @MaxLength(128)
  discipline?: string | null;

  @IsOptional() @IsString() @MaxLength(8000)
  description?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  url?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class UpdateEventDto extends PartialType(EventDto) {}

export class OsmImportDto {
  /** Two-letter codes to import; empty or absent means every state. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(51)
  @Matches(/^[A-Z]{2}$/, { each: true })
  states?: string[];
}
