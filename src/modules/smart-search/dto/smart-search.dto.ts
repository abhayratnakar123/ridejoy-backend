import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  DISTANCE,
  FUN,
  LENGTH,
  WHEN,
  WHO,
  type Distance,
  type Fun,
  type TripLength,
  type When,
  type Who,
} from '../trip-recommender';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class SmartSearchBodyDto {
  @ApiProperty({
    example:
      'Driving from Sioux Falls to Phoenix with 3 horses, leaving March 12',
    description: 'The trip in the rider’s own words.',
  })
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  text!: string;

  @ApiPropertyOptional({
    example: '2026-11-22',
    description:
      'The rider’s own date (YYYY-MM-DD), so "tonight" means their night, not the server’s.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  today?: string;

  @ApiPropertyOptional({
    example: 39.9626,
    description:
      'Where the rider is now, if they shared it. A bare town name ("York") is read as the one nearest them.',
  })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ example: -76.7277 })
  @IsOptional()
  @IsLongitude()
  longitude?: number;
}

export class TripPlaceDto {
  @ApiProperty({ example: 43.5446 })
  @IsLatitude()
  latitude!: number;

  @ApiProperty({ example: -96.7311 })
  @IsLongitude()
  longitude!: number;

  @ApiProperty({ example: 'Sioux Falls, SD' })
  @IsString()
  @MaxLength(120)
  label!: string;
}

export class TripPlanBodyDto {
  @ApiProperty({ type: TripPlaceDto })
  @ValidateNested()
  @Type(() => TripPlaceDto)
  from!: TripPlaceDto;

  @ApiProperty({ type: TripPlaceDto })
  @ValidateNested()
  @Type(() => TripPlaceDto)
  to!: TripPlaceDto;

  @ApiPropertyOptional({
    type: [TripPlaceDto],
    description: 'Stops to drive through on the way, in order (at most 5).',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => TripPlaceDto)
  via?: TripPlaceDto[];

  @ApiPropertyOptional({
    example: '2027-03-12',
    description: 'Day you leave, YYYY-MM-DD.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;

  @ApiPropertyOptional({
    example: 8,
    description: 'Hours of driving a day. Default 8.',
  })
  @IsOptional()
  @IsInt()
  @Min(3)
  @Max(14)
  hoursPerDay?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Put Big-rig friendly stops first.',
  })
  @IsOptional()
  @IsBoolean()
  bigRig?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'Bringing a dog or other pet: leave out stays that say no pets.',
  })
  @IsOptional()
  @IsBoolean()
  pets?: boolean;
}

/** Answers from the trip chat. Every one is optional: riders can skip. */
export class RecommendTripBodyDto {
  @ApiPropertyOptional({ enum: WHEN })
  @IsOptional()
  @IsIn(WHEN)
  when?: When;

  @ApiPropertyOptional({ enum: LENGTH })
  @IsOptional()
  @IsIn(LENGTH)
  length?: TripLength;

  @ApiPropertyOptional({ enum: ['own', 'theirs'] })
  @IsOptional()
  @IsIn(['own', 'theirs'])
  horses?: 'own' | 'theirs';

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(40)
  horseCount?: number;

  @ApiPropertyOptional({ enum: DISTANCE })
  @IsOptional()
  @IsIn(DISTANCE)
  distance?: Distance;

  @ApiPropertyOptional({ enum: FUN, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FUN.length)
  @IsIn(FUN, { each: true })
  fun?: Fun[];

  @ApiPropertyOptional({ enum: WHO })
  @IsOptional()
  @IsIn(WHO)
  who?: Who;

  @ApiPropertyOptional({
    description: 'Anything the rider typed instead of tapping.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ example: '2026-11-23' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  today?: string;

  @ApiPropertyOptional({ example: 39.9626 })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ example: -76.7277 })
  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({
    example: ['WY', 'MT'],
    description:
      'Only trips in these states (from `states` on the smart-search result).',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(51)
  @Matches(/^[A-Za-z]{2}$/, { each: true })
  states?: string[];

  @ApiPropertyOptional({
    description: 'Bringing a dog or other pet: only stays that allow pets.',
  })
  @IsOptional()
  @IsBoolean()
  pets?: boolean;
}
