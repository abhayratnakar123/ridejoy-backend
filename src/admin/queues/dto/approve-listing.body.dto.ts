import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';

/**
 * Approving a listing normally needs no body.
 *
 * The one exception is a listing whose own custom cancellation policy is still
 * awaiting review: publishing past that needs a stated reason, which is written
 * to the audit log. Approving without one returns 409 and
 * `error.code = CANCELLATION_POLICY_PENDING_REVIEW`, so the console can prompt
 * for the reason and retry.
 */
export class ApproveListingBodyDto {
  @ApiPropertyOptional({
    description:
      'Why this listing may go live before its cancellation policy is reviewed. ' +
      'Required only when one is pending.',
    example: 'Host switched to Moderate in the app; ladder withdrawal pending.',
  })
  @IsOptional()
  @IsString()
  @Length(3, 500)
  cancellation_override_reason?: string;
}
