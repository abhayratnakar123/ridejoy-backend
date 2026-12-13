import { IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class PublishPropertyDto {
  @ApiPropertyOptional({ description: 'Force publish even with warnings' })
  @IsOptional()
  force?: boolean;
}
