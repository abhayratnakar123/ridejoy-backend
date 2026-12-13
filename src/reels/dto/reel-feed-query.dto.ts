import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class ReelFeedQueryDto {
  @ApiPropertyOptional({
    description:
      'Opaque cursor from the previous page. Omit for the first page. Keyset-based, so new reels posted mid-scroll cannot cause duplicate or skipped items the way an offset page number would.',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  limit?: number;
}
