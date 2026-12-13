import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

/**
 * One rung of a refund ladder.
 *
 * Evaluation at cancel time, with tiers sorted `daysBefore` descending: take
 * the first rung whose `daysBefore` is less than or equal to the number of
 * whole days until check-in. Cancelling inside the tightest window matches no
 * rung and refunds nothing, so a trailing `{ daysBefore: 0 }` rung is only
 * needed if you want a floor above 0%.
 */
export class CancellationTierDto {
  @ApiProperty({
    description:
      'Days before check-in from which this rung applies. A traveler cancelling this many days out or more gets `refundPercent` back.',
    example: 14,
    minimum: 0,
    maximum: 365,
  })
  @IsInt()
  @Min(0)
  @Max(365)
  daysBefore!: number;

  @ApiProperty({
    description:
      'Percentage of the booking total refunded at this rung. The non-refundable deposit, if any, is deducted afterwards.',
    example: 100,
    minimum: 0,
    maximum: 100,
  })
  @IsInt()
  @Min(0)
  @Max(100)
  refundPercent!: number;
}
