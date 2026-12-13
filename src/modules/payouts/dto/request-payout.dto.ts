import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class RequestPayoutDto {
  @ApiProperty({ description: 'Amount to withdraw in cents (e.g. 10000 = $100.00)', example: 10000 })
  @IsInt()
  @Min(100, { message: 'Minimum payout is $1.00 (100 cents)' })
  amountCents!: number;
}
