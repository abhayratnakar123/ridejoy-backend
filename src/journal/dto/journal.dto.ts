import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateJournalThemeDto {
  @ApiProperty({
    description: '1–3 colors for the travel journal, as #RRGGBB',
    example: ['#F28DA6', '#7FD1C7'],
    type: [String],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @Matches(/^#[0-9A-Fa-f]{6}$/, { each: true })
  colors!: string[];
}

export class AddJournalPhotoDto {
  @ApiProperty({ description: 'The stay (booking) this photo belongs to' })
  @IsUUID()
  bookingId!: string;

  @ApiProperty({ description: 'Uploaded image URL (Cloudinary)' })
  @IsUrl({ protocols: ['https'], require_protocol: true })
  url!: string;

  @ApiPropertyOptional({ example: 'me & Dolly ♡' })
  @IsOptional()
  @IsString()
  @MaxLength(140)
  caption?: string;
}
