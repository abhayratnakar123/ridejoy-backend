import {
  IsString,
  IsEnum,
  IsBoolean,
  IsOptional,
  IsInt,
  IsUrl,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AddMediaDto {
  @ApiProperty({ description: 'Media URL' })
  @IsUrl()
  url: string;

  @ApiProperty({
    description: 'Media type',
    enum: ['photo', 'video', 'virtual_tour', 'floor_plan'],
    example: 'photo',
  })
  @IsEnum(['photo', 'video', 'virtual_tour', 'floor_plan'])
  mediaType: 'photo' | 'video' | 'virtual_tour' | 'floor_plan';

  @ApiPropertyOptional({ description: 'Media caption' })
  @IsOptional()
  @IsString()
  caption?: string;

  @ApiPropertyOptional({ description: 'Alt text for accessibility' })
  @IsOptional()
  @IsString()
  altText?: string;

  @ApiPropertyOptional({ description: 'Display order' })
  @IsOptional()
  @IsInt()
  displayOrder?: number;

  @ApiPropertyOptional({ description: 'Set as cover image' })
  @IsOptional()
  @IsBoolean()
  isCover?: boolean;

  @ApiPropertyOptional({ description: 'Make public' })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @ApiPropertyOptional({ description: 'Image width' })
  @IsOptional()
  @IsInt()
  width?: number;

  @ApiPropertyOptional({ description: 'Image height' })
  @IsOptional()
  @IsInt()
  height?: number;

  @ApiPropertyOptional({ description: 'File size in bytes' })
  @IsOptional()
  @IsInt()
  fileSize?: number;

  @ApiPropertyOptional({ description: 'MIME type' })
  @IsOptional()
  @IsString()
  mimeType?: string;

  @ApiPropertyOptional({
    description: 'Photo category for grouping in the listing flow',
    enum: ['guest', 'arrival', 'vibe', 'horse_facility', 'riding', 'other'],
    example: 'guest',
  })
  @IsOptional()
  @IsString()
  category?: string;
}
