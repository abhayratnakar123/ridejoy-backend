import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PayoutStatus } from '../entities/payout.entity';

export class PayoutResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() hostId!: string;
  @ApiProperty({ description: 'Amount in cents', example: 10000 }) amountCents!: number;
  @ApiProperty({ description: 'Amount in dollars', example: '100.00' }) amount!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ enum: PayoutStatus }) status!: PayoutStatus;
  @ApiPropertyOptional() stripeTransferId!: string | null;
  @ApiPropertyOptional() failureReason!: string | null;
  @ApiProperty() requestedAt!: string;
  @ApiPropertyOptional() processedAt!: string | null;
}
