import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsUrl,
  IsString,
  Length,
} from 'class-validator';
import { REPORT_CATEGORIES } from '../../reports/entities/report.entity';

/**
 * The reel-report body. Deliberately a subset of `CreateReportDto`: the
 * reported reel comes from the URL and its author is derived server-side, so
 * there is no field a client could use to aim the report at someone else.
 */
export class ReportReelDto {
  @ApiProperty({
    enum: REPORT_CATEGORIES,
    description:
      'Why the video is being reported. sexual_content, violence, hate_speech, spam and copyright are the video-facing reasons.',
  })
  @IsEnum(REPORT_CATEGORIES)
  category!: (typeof REPORT_CATEGORIES)[number];

  @ApiProperty({
    description: 'What the reporter says is wrong',
    maxLength: 2000,
  })
  @IsString()
  @Length(1, 2000)
  body!: string;

  @ApiPropertyOptional({
    description: 'Cloudinary URLs of supporting screenshots',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUrl({}, { each: true })
  screenshots?: string[];
}
