import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { CANCELLATION_PRESETS } from '../../../bookings/cancellation-policy';
import type { CancellationPreset } from '../../../bookings/cancellation-policy';

/**
 * Picks one of the three RideJoy windows.
 *
 * The allowed values come from the engine rather than being re-typed here, so
 * a fourth preset cannot pass validation and then fall through to the engine's
 * default arm — which refunds in full.
 */
export class SetCancellationPresetDto {
  @ApiProperty({
    enum: CANCELLATION_PRESETS,
    example: 'moderate',
    description:
      'Full refund when cancelling at least this many days before check-in, ' +
      'the boundary day included: flexible = 1 day, moderate = 5 days, ' +
      'strict = 14 days. Matches the wording the listing wizard shows hosts.',
  })
  @IsIn(CANCELLATION_PRESETS as unknown as string[])
  preset!: CancellationPreset;
}
