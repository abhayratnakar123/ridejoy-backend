import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
} from 'class-validator';

import { REPORT_CATEGORIES } from '../entities/report.entity';

export class CreateReportDto {
  /**
   * The offending message. When present the server derives the reported user
   * and the conversation from it — clients never pass `reportedUserId` for a
   * message report, so a caller can't mis-attribute one user's message to
   * another.
   */
  @ApiPropertyOptional({ description: 'Message UUID being reported' })
  @IsOptional()
  @IsUUID()
  messageId?: string;

  /**
   * The offending reel. Like `messageId`, the reported user is derived from it
   * — the author of the video — so a caller cannot pin someone else's reel on
   * an unrelated account.
   */
  @ApiPropertyOptional({
    description: 'Reel (stay memory) UUID being reported',
  })
  @IsOptional()
  @IsUUID()
  memoryId?: string;

  /** Only for reports that aren't about a specific message or reel. */
  @ApiPropertyOptional({ description: 'User UUID being reported' })
  @IsOptional()
  @IsUUID()
  reportedUserId?: string;

  @ApiPropertyOptional({ description: 'Related booking UUID' })
  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @ApiProperty({
    enum: REPORT_CATEGORIES,
    description:
      'sexual_content / violence / hate_speech / spam / copyright are the video-facing reasons; the rest describe conduct.',
  })
  @IsEnum(REPORT_CATEGORIES)
  category!: (typeof REPORT_CATEGORIES)[number];

  @ApiProperty({
    description: 'What the reporter says happened',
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
