import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RefundBookingBodyDto {
  @ApiProperty({
    example: 12500,
    description:
      'Cents to refund. Clamped server-side to what is still outstanding. ' +
      'At least 1 — "refund nothing" is a refund-queue decision, not an ad-hoc action.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount_cents!: number;

  @ApiProperty({ description: 'Recorded in the audit log.' })
  @IsString()
  @MinLength(1)
  reason!: string;

  @ApiPropertyOptional({
    example: 0,
    description:
      'The refund total shown on the screen this decision was made from, ' +
      'straight from GET /admin/bookings/:id/refund-context. If the booking has ' +
      'been refunded since, the request is rejected with 409 rather than paying ' +
      'out against numbers that have moved. Omit only for scripted calls.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expected_already_refunded_cents?: number;
}
