import { ApiProperty } from '@nestjs/swagger';

export class BalanceResponseDto {
  @ApiProperty({ description: 'Available to withdraw in cents', example: 30000 })
  availableBalanceCents!: number;

  @ApiProperty({ description: 'Available to withdraw in dollars', example: '300.00' })
  availableBalance!: string;

  @ApiProperty({ description: 'Total earned from completed bookings in cents' })
  totalEarnedCents!: number;

  @ApiProperty({ description: 'Total earned in dollars' })
  totalEarned!: string;

  @ApiProperty({ description: 'Total already paid out in cents' })
  totalPaidOutCents!: number;

  @ApiProperty({ description: 'Total already paid out in dollars' })
  totalPaidOut!: string;

  @ApiProperty({ example: 'usd' })
  currency!: string;
}
