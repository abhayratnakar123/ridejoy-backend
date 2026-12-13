import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsUUID,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class AddCalendarFeedDto {
  @ApiProperty({ example: 'Airbnb' })
  @IsString()
  @MaxLength(60)
  name!: string;

  @ApiProperty({
    example: 'https://www.airbnb.com/calendar/ical/123.ics?s=abc',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(2000)
  url!: string;

  @ApiPropertyOptional({
    description:
      'Units one event takes (e.g. 1 stall). Omit or null to block the whole listing.',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  units?: number | null;
}

export class UpdateCalendarFeedDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  units?: number | null;
}

export class AddFarmCalendarFeedDto extends AddCalendarFeedDto {
  @ApiProperty({
    type: [String],
    description:
      'The RideJoy listings this calendar blocks (one or more of yours).',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  propertyIds!: string[];
}

export class UpdateFarmCalendarFeedDto extends UpdateCalendarFeedDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  propertyIds?: string[];
}
