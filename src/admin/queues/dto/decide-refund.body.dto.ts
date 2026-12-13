import { IsInt, IsString, Length, Min } from 'class-validator';

export class DecideRefundBodyDto {
  /**
   * Amount to refund, in cents. Clamped server-side to what is still
   * outstanding on the booking, so a retry cannot double-pay.
   */
  @IsInt()
  @Min(0)
  refund_amount_cents!: number;

  /** Why this amount — recorded in the audit log and shown to the traveler. */
  @IsString()
  @Length(1, 1000)
  reason!: string;
}
