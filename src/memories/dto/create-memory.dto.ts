import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class MemoryMediaDto {
  @ApiProperty({ description: 'URL of the uploaded photo or video' })
  @IsUrl()
  url!: string;

  @ApiProperty({ enum: ['photo', 'video'], example: 'photo' })
  @IsEnum(['photo', 'video'])
  type!: 'photo' | 'video';

  @ApiPropertyOptional({
    description: 'Thumbnail/poster URL (recommended for videos)',
  })
  @IsOptional()
  @IsUrl()
  thumbnailUrl?: string;

  @ApiPropertyOptional({ description: 'Pixel width' })
  @IsOptional()
  @IsInt()
  @Min(1)
  width?: number;

  @ApiPropertyOptional({ description: 'Pixel height' })
  @IsOptional()
  @IsInt()
  @Min(1)
  height?: number;

  @ApiPropertyOptional({ description: 'Video duration in seconds' })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationSec?: number;
}

export class CreateMemoryDto {
  @ApiProperty({ description: 'UUID of the property the memory is from' })
  @IsUUID()
  propertyId!: string;

  @ApiPropertyOptional({
    description: 'Caption for the memory',
    example: 'Sunrise trail ride 🐴',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  caption?: string;

  @ApiProperty({
    description: 'Ordered photos/videos for this memory (1–20 items)',
    type: [MemoryMediaDto],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => MemoryMediaDto)
  media!: MemoryMediaDto[];

  @ApiProperty({
    description:
      'UUID of the booking (stay) this memory is from. Required: memories are per-stay, so a repeat guest posts a separate memory for each booking at the same property.',
  })
  @IsUUID()
  bookingId!: string;
}
