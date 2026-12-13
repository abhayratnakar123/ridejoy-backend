import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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

export class CreateReviewDto {
  @ApiProperty({ description: 'UUID of the property being reviewed' })
  @IsUUID()
  propertyId!: string;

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
    description: 'Written feedback',
    example: 'Great stay, very clean and the host was helpful!',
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
      '"Was this stay big-rig friendly?" — room for a long rig to pull through ' +
      'or turn around. Leave it out for "not sure". When guests say yes and ' +
      'none say no, the listing gets the Big-rig friendly tag.',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  bigRigFriendly?: boolean;

  @ApiPropertyOptional({
    description:
      '"Did you feel safe here as a woman?" Only counted when the reviewer is a woman ' +
      '(GET travelers/identity → asksWomenSafety). Leave out for "not sure". Private: ' +
      'feeds the pink heart; the host is never told who answered.',
  })
  @IsOptional()
  @IsBoolean()
  womenFeltSafe?: boolean;

  @ApiPropertyOptional({
    description:
      '"Did it feel open and affirming?" Only counted when the reviewer identifies as ' +
      'LGBTQ+ (asksLgbtqAffirming). Leave out for "not sure". Private: feeds the rainbow heart.',
  })
  @IsOptional()
  @IsBoolean()
  lgbtqAffirming?: boolean;

  @ApiProperty({
    description:
      'UUID of the completed booking (stay) this review is for. Reviews are ' +
      'per-booking — each completed stay can be reviewed once, so this is required.',
  })
  @IsUUID()
  bookingId!: string;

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
