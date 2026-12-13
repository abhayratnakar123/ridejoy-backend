import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

export class ListParksQueryDto {
  @ApiPropertyOptional({
    example: 'California,WY',
    description:
      'Comma-separated states to filter by. Accepts 2-letter codes ("WY") or full names ("Wyoming"), case-insensitive.',
  })
  @IsOptional()
  @IsArray()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value.split(',').map((s) => s.trim()).filter(Boolean)
      : value,
  )
  state?: string[];

  @ApiPropertyOptional({ example: 'yellowstone', description: 'Search by park name' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ example: true, description: 'Filter by horse camping availability' })
  @IsOptional()
  @Type(() => String)
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return undefined;
  })
  @IsBoolean()
  has_horse_camping?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Filter by horse-friendly trails' })
  @IsOptional()
  @Type(() => String)
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return undefined;
  })
  @IsBoolean()
  has_horse_trails?: boolean;

  @ApiPropertyOptional({ example: 10, description: 'Minimum rideable terrain in miles (only parks with miles-based terrain data)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  min_rideable_miles?: number;

  @ApiPropertyOptional({ example: 30, description: 'Maximum rideable terrain in miles (only parks with miles-based terrain data)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  max_rideable_miles?: number;

  @ApiPropertyOptional({ example: 24, minimum: 1, maximum: 50, description: 'Number of results per page (max 50)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 24;

  @ApiPropertyOptional({ description: 'Paste next_cursor from previous response to get the next page' })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ example: 37.7749, description: 'Latitude for geo-radius search (required with near_lng and radius)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  near_lat?: number;

  @ApiPropertyOptional({ example: -122.4194, description: 'Longitude for geo-radius search (required with near_lat and radius)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  near_lng?: number;

  @ApiPropertyOptional({ example: 50, minimum: 1, description: 'Search radius in miles — requires near_lat and near_lng. No upper bound; the page limit caps how many parks come back.' })
  @ValidateIf((o) => o.radius !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  radius?: number;

  @ApiPropertyOptional({ enum: ['newest', 'name', 'distance'], example: 'newest', description: 'Sort order, newest first by default — distance requires near_lat/near_lng' })
  @IsOptional()
  @IsString()
  sort?: 'newest' | 'name' | 'distance';
}
