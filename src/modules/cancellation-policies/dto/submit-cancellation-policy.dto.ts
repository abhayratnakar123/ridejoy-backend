import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CancellationTierDto } from './cancellation-tier.dto';
import { IsValidTierLadder } from '../validators/is-valid-tier-ladder.validator';

/**
 * A host's proposed cancellation terms for one listing.
 *
 * Submitting creates a new `pending` version for admin review; it does not
 * change what applies to existing or new bookings until an admin approves it.
 * The tiers are what travelers are shown and what pre-fills the admin's refund
 * decision — they are a *proposed* schedule reviewed on cancellation, not an
 * automatic payout.
 */
export class SubmitCancellationPolicyDto {
  @ApiProperty({
    type: [CancellationTierDto],
    description:
      'Refund ladder. Order does not matter — it is normalized to widest window first before saving. Must not repeat a window, and must not refund more for cancelling later.',
    example: [
      { daysBefore: 14, refundPercent: 100 },
      { daysBefore: 7, refundPercent: 50 },
      { daysBefore: 0, refundPercent: 0 },
    ],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CancellationTierDto)
  @IsValidTierLadder()
  tiers!: CancellationTierDto[];

  @ApiPropertyOptional({
    description:
      'Free-text caveats for the admin reviewing a cancellation — weather closures, illness, and so on. Read by a human; never parsed or enforced automatically.',
    example: 'Weather closures and horse illness handled case by case.',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({
    description:
      'Deposit withheld from any refund, in CENTS. Defaults to the listing’s existing non-refundable deposit. Note the listing wizard stores that value in dollars; this field is cents, like every other amount in the API.',
    example: 5000,
    minimum: 0,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  nonRefundableDepositCents?: number;
}
