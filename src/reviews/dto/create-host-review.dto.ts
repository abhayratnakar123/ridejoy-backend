import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateHostReviewDto {
  @ApiProperty({
    description:
      'UUID of the completed booking whose traveler is being reviewed',
  })
  @IsUUID()
  bookingId!: string;

  @ApiProperty({
    description: 'Star rating, 1 (bad) to 5 (great)',
    minimum: 1,
    maximum: 5,
    example: 5,
  })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional({
    description: 'Written feedback about the traveler',
    example: 'Respectful guest, left the site spotless. Welcome back anytime!',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  text?: string;

  @ApiPropertyOptional({
    description: 'Optional photo URLs',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  photos?: string[];

  @ApiPropertyOptional({
    description:
      'Sticker ids for a guest book note (e.g. shoe, flower, heart, star, ten) or the host stamp for a journal note (soon, trails, safe). Up to 8.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @Matches(/^[a-z0-9-]{1,24}$/, { each: true })
  stickers?: string[];
}
