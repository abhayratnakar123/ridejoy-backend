import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StripeConnectStatus } from '../../../users/entities/user.entity';

export class ConnectStatusResponseDto {
  @ApiProperty({ enum: StripeConnectStatus })
  status!: StripeConnectStatus;

  @ApiProperty({ description: 'True when the host can receive payouts' })
  payoutsEnabled!: boolean;

  @ApiProperty({ description: 'True when a Connect account has been created' })
  accountLinked!: boolean;

  @ApiPropertyOptional()
  completedAt!: string | null;
}
