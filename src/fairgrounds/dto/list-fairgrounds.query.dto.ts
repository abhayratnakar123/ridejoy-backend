import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateIf } from 'class-validator';

export class ListFairgroundsQueryDto {
  @ApiPropertyOptional({
    example: 'WI,Minnesota',
    description: 'Comma-separated states: two-letter codes or full names, case-insensitive.',
  })
  @IsOptional()
  @IsArray()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : value,
  )
  state?: string[];

  @ApiPropertyOptional({ example: 'county', description: 'Search by name or city' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ example: 24, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 24;

  @ApiPropertyOptional({ description: 'next_cursor from the previous page' })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ example: 44.5 })
  @ValidateIf((o: ListFairgroundsQueryDto) => o.near_lng !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  near_lat?: number;

  @ApiPropertyOptional({ example: -89.5 })
  @ValidateIf((o: ListFairgroundsQueryDto) => o.near_lat !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  near_lng?: number;

  @ApiPropertyOptional({ example: 100, description:
      'Search radius in miles (needs near_lat/near_lng). Default 100. 500 or more means no distance cap — ' +
      'every fairground, nearest first.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  radius?: number;

  @ApiPropertyOptional({ enum: ['name', 'distance'], description: 'Defaults to distance when near_* is given' })
  @IsOptional()
  @IsIn(['name', 'distance'])
  sort?: 'name' | 'distance';
}
