import { ApiProperty } from '@nestjs/swagger';

export class PropertyStatDto {
  @ApiProperty() propertyId!: string;
  @ApiProperty() title!: string | null;

  @ApiProperty({ description: 'Total earnings in dollars (completed bookings only)' })
  totalEarnings!: string;

  @ApiProperty({ description: 'Total earnings in cents (completed bookings only)' })
  totalEarningsCents!: number;

  @ApiProperty({ description: 'Count of confirmed + completed bookings' })
  totalBooked!: number;

  @ApiProperty({ description: 'Count of cancelled bookings' })
  totalCancelled!: number;

  @ApiProperty({ description: 'Count of pending + awaiting_host bookings' })
  totalPending!: number;
}

export class HostStatsResponseDto {
  @ApiProperty({ description: 'Total earnings in dollars (completed bookings only)' })
  totalEarnings!: string;

  @ApiProperty({ description: 'Total earnings in cents (completed bookings only)' })
  totalEarningsCents!: number;

  @ApiProperty({
    description: 'Earnings in dollars from bookings that completed last calendar month',
  })
  lastMonthEarnings!: string;

  @ApiProperty({
    description: 'Earnings in cents from bookings that completed last calendar month',
  })
  lastMonthEarningsCents!: number;

  @ApiProperty({ description: 'Count of confirmed + completed bookings' })
  totalBooked!: number;

  @ApiProperty({ description: 'Count of cancelled bookings' })
  totalCancelled!: number;

  @ApiProperty({ description: 'Count of pending + awaiting_host bookings' })
  totalPending!: number;

  @ApiProperty({ type: [PropertyStatDto] })
  perProperty!: PropertyStatDto[];
}
