import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, Max, Min } from 'class-validator';

/**
 * Admin payload to update marketplace fees. Both fields are optional so an
 * admin can change just one — only the provided fields are applied.
 */
export class UpdateFeesDto {
  @ApiPropertyOptional({
    description: 'Traveler service fee as a percentage of the base amount (0–100).',
    example: 10,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  travelerServiceFeePercent?: number;

  @ApiPropertyOptional({
    description: 'Host service fee as a percentage of the base amount (0–100), deducted from host payouts.',
    example: 3,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  hostServiceFeePercent?: number;
}
