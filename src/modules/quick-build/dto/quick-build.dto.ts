import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  EXPERIENCE_DURATIONS,
  QUICK_BUILD_EXTRAS,
  QUICK_BUILD_KINDS,
  QUICK_BUILD_OTHER_FOR,
  type ExperienceDuration,
  type QuickBuildExtra,
  type QuickBuildKind,
  type QuickBuildOtherFor,
} from '../quick-build.kinds';

/**
 * Hosts type these freely (the app's "describe what you offer" box has no
 * limit), so trim and cut to length rather than failing the whole build.
 */
const fitText =
  (max: number) =>
  ({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().slice(0, max) : value;

/**
 * Upload responses carry both `url` (http://) and `secureUrl` (https://); a
 * client that picks the plain one shouldn't fail the whole build over it.
 */
const toHttps = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? (value as unknown[]).map((v: unknown) =>
        typeof v === 'string' ? v.trim().replace(/^http:\/\//i, 'https://') : v,
      )
    : value;

/** Prices typed as 37.499 shouldn't sink the build; keep cents. */
const toCents = ({ value }: { value: unknown }) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value * 100) / 100
    : value;

export class QuickBuildItemDto {
  @ApiProperty({ enum: QUICK_BUILD_KINDS })
  @IsIn(QUICK_BUILD_KINDS as unknown as string[])
  kind!: QuickBuildKind;

  @ApiPropertyOptional({ minimum: 1, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  count?: number;

  @ApiProperty({
    description: 'Per horse, per site/night, or per person — by kind.',
  })
  @Transform(toCents)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100000)
  price!: number;

  @ApiPropertyOptional({ enum: Object.keys(QUICK_BUILD_EXTRAS), isArray: true })
  @IsOptional()
  @IsArray()
  @IsIn(Object.keys(QUICK_BUILD_EXTRAS), { each: true })
  extras?: QuickBuildExtra[];

  @ApiPropertyOptional({
    description: 'Photo URLs from POST forms/upload/single, cover first.',
  })
  @IsOptional()
  @Transform(toHttps)
  @IsArray()
  @ArrayMaxSize(20)
  @IsUrl({ protocols: ['https'], require_protocol: true }, { each: true })
  photos?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(fitText(120))
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ description: 'The host’s own words about this item.' })
  @IsOptional()
  @Transform(fitText(2000))
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  sleeps?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  nights?: number;

  @ApiPropertyOptional({ enum: EXPERIENCE_DURATIONS })
  @IsOptional()
  @IsIn(EXPERIENCE_DURATIONS as unknown as string[])
  duration?: ExperienceDuration;

  @ApiPropertyOptional({ enum: QUICK_BUILD_OTHER_FOR })
  @IsOptional()
  @IsIn(QUICK_BUILD_OTHER_FOR as unknown as string[])
  otherFor?: QuickBuildOtherFor;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(fitText(80))
  @IsString()
  @MaxLength(80)
  otherName?: string;
}

export class QuickBuildAddressDto {
  @ApiProperty() @IsString() @MaxLength(200) street!: string;
  @ApiProperty() @IsString() @MaxLength(100) city!: string;
  @ApiProperty() @IsString() @MaxLength(60) state!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  zipcode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2)
  country?: string;
  @ApiProperty() @IsNumber() @Min(-90) @Max(90) latitude!: number;
  @ApiProperty() @IsNumber() @Min(-180) @Max(180) longitude!: number;
}

const CHECK_IN = [
  'anytime',
  'after_2pm',
  '3_to_8pm',
  'by_arrangement',
] as const;
const CHECK_OUT = ['flexible', '10am', '11am', 'noon'] as const;
const PARKING = ['pull_through', 'back_in', 'both'] as const;
const PAPERWORK = ['coggins', 'coggins_health', 'none'] as const;
const QUIET = ['10pm_7am', '9pm_6am', 'none'] as const;
const CANCEL = ['flexible', 'moderate', 'strict'] as const;

export class QuickBuildFarmDto {
  @ApiPropertyOptional({ enum: CHECK_IN })
  @IsOptional()
  @IsIn(CHECK_IN as unknown as string[])
  checkIn?: (typeof CHECK_IN)[number];

  @ApiPropertyOptional({ enum: CHECK_OUT })
  @IsOptional()
  @IsIn(CHECK_OUT as unknown as string[])
  checkOut?: (typeof CHECK_OUT)[number];

  @ApiPropertyOptional({ enum: PARKING })
  @IsOptional()
  @IsIn(PARKING as unknown as string[])
  parking?: (typeof PARKING)[number];

  @ApiPropertyOptional({ minimum: 20, maximum: 80 })
  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(80)
  maxTrailerFt?: number;

  @ApiPropertyOptional({ enum: PAPERWORK })
  @IsOptional()
  @IsIn(PAPERWORK as unknown as string[])
  paperwork?: (typeof PAPERWORK)[number];

  @ApiPropertyOptional({ enum: QUIET })
  @IsOptional()
  @IsIn(QUIET as unknown as string[])
  quietHours?: (typeof QUIET)[number];

  @ApiPropertyOptional({ enum: CANCEL })
  @IsOptional()
  @IsIn(CANCEL as unknown as string[])
  cancellation?: (typeof CANCEL)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(1000)
  hayPerBale?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(1000)
  shavingsPerBag?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(1000)
  feedPerDay?: number;
}

export class QuickBuildDto {
  @ApiProperty({ type: [QuickBuildItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => QuickBuildItemDto)
  items!: QuickBuildItemDto[];

  @ApiPropertyOptional({ description: 'Defaults to the host’s business name.' })
  @IsOptional()
  @Transform(fitText(80))
  @IsString()
  @MaxLength(80)
  farmName?: string;

  @ApiPropertyOptional({
    type: QuickBuildFarmDto,
    description:
      'Farm-wide arrival, rules, extras and cancellation, applied to every listing.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => QuickBuildFarmDto)
  farm?: QuickBuildFarmDto;

  @ApiPropertyOptional({
    type: QuickBuildAddressDto,
    description:
      'Where the listings are. Defaults to the address in the host’s profile.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => QuickBuildAddressDto)
  address?: QuickBuildAddressDto;
}
