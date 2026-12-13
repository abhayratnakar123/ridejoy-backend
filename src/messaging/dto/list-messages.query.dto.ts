import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListMessagesQueryDto {
  @ApiPropertyOptional({
    description:
      'Cursor: ISO timestamp of the oldest message you already have. Returns messages strictly older than this.',
  })
  @IsOptional()
  @IsDateString()
  before?: string;

  @ApiPropertyOptional({ default: 30, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ListConversationsQueryDto {
  @ApiPropertyOptional({
    description: 'Which inbox to read: your traveler inbox or your host inbox',
    enum: ['traveler', 'host'],
    default: 'traveler',
  })
  @IsOptional()
  role?: 'traveler' | 'host';

  @ApiPropertyOptional({
    description: 'Cursor: ISO timestamp of the oldest thread you already have',
  })
  @IsOptional()
  @IsDateString()
  before?: string;

  @ApiPropertyOptional({ default: 20, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Include archived threads',
    default: false,
  })
  @IsOptional()
  @Type(() => Boolean)
  includeArchived?: boolean;
}
