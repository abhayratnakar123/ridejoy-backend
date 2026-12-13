import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { AlertCategory } from '../../../parks/entities/park-alert.entity';
import { FeeDto, LatLngDto } from './park.dto';

// ----------------------------------------------------------------------------
// Campgrounds
// ----------------------------------------------------------------------------

export class CampgroundDto {
  @IsString() @MinLength(2) @MaxLength(256)
  name!: string;

  @IsOptional() @IsString() @MaxLength(8000)
  description?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  url?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => LatLngDto)
  location?: LatLngDto | null;

  @IsOptional() @IsInt() @Min(0) @Max(100000) totalSites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) horseSites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) groupSites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) tentOnlySites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) electricalHookupSites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) rvOnlySites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) walkBoatSites?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) otherSites?: number;

  @IsOptional() @IsString() @MaxLength(8000)
  reservationInfo?: string | null;

  @IsOptional() @IsString() @MaxLength(2048)
  reservationUrl?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => FeeDto)
  fees?: FeeDto[] | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class UpdateCampgroundDto extends PartialType(CampgroundDto) {}

// ----------------------------------------------------------------------------
// Trails
// ----------------------------------------------------------------------------

/** GeoJSON LineString, [lng, lat] pairs — the shape the trail map draws. */
export class LineStringDto {
  @IsIn(['LineString'])
  type!: 'LineString';

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(20000)
  @IsArray({ each: true })
  @IsNumber({}, { each: true })
  coordinates!: [number, number][];
}

export class TrailDto {
  @IsString() @MinLength(2) @MaxLength(256)
  name!: string;

  @IsOptional() @IsString() @MaxLength(64)
  surface?: string | null;

  @IsOptional() @IsIn(['easy', 'moderate', 'difficult', 'expert'])
  difficulty?: string | null;

  @IsOptional() @IsInt() @Min(0) @Max(5_000_000)
  lengthMeters?: number;

  @IsOptional() @IsBoolean() horseFriendly?: boolean;
  @IsOptional() @IsBoolean() bicycleAllowed?: boolean;
  @IsOptional() @IsBoolean() footAllowed?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => LineStringDto)
  geometry?: LineStringDto | null;
}

export class UpdateTrailDto extends PartialType(TrailDto) {}

export class TrailListQueryDto {
  @IsOptional() @IsIn(['all', 'manual', 'osm', 'irma'])
  source?: 'all' | 'manual' | 'osm' | 'irma';

  @IsOptional() @IsString() @MaxLength(256)
  q?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  offset?: number = 0;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number = 50;
}

// ----------------------------------------------------------------------------
// Alerts
// ----------------------------------------------------------------------------

export const ALERT_CATEGORIES: AlertCategory[] = ['Information', 'Caution', 'Park Closure', 'Danger'];

export class AlertDto {
  @IsString() @MinLength(2) @MaxLength(512)
  title!: string;

  @IsOptional() @IsString() @MaxLength(8000)
  description?: string | null;

  @IsIn(ALERT_CATEGORIES)
  category!: AlertCategory;

  @IsOptional() @IsString() @MaxLength(2048)
  url?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class UpdateAlertDto extends PartialType(AlertDto) {}
