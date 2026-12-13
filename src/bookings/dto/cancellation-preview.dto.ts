import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * What cancelling a booking right now would cost the traveler.
 *
 * Read-only: asking for this never moves money or changes the booking. It is
 * computed by the same function the cancel itself uses, so the figure shown in
 * a confirm dialog is the figure that gets paid.
 *
 * The amounts reconcile exactly:
 * `paidCents = refundCents + depositWithheldCents + serviceFeeWithheldCents`.
 */
export class CancellationPreviewDto {
  @ApiProperty() bookingId!: string;

  @ApiProperty({
    example: true,
    description: 'The booking is in a state where the traveler may cancel.',
  })
  cancellable!: boolean;

  @ApiProperty({ example: 32550, description: 'What the traveler paid.' })
  paidCents!: number;

  @ApiProperty({
    example: 25000,
    description: 'What would be returned to the traveler.',
  })
  refundCents!: number;

  @ApiProperty({
    example: 5000,
    description:
      'Withheld for the host: their non-refundable deposit, plus anything the cancellation policy keeps on top of it when cancelling late.',
  })
  depositWithheldCents!: number;

  @ApiProperty({
    example: 2550,
    description:
      'Withheld by RideJoy as the service fee. Kept whenever the traveler is the one cancelling; returned when the host cancels or never responds.',
  })
  serviceFeeWithheldCents!: number;

  @ApiProperty({
    example: false,
    description:
      'This listing uses a custom cancellation policy, so the amounts above are an estimate that RideJoy reviews before any money moves. Say so in the dialog rather than promising a figure.',
  })
  requiresAdminReview!: boolean;

  @ApiProperty({ example: 'usd' })
  currency!: string;

  @ApiProperty({
    example:
      'You would be refunded $250.00 of $325.50 — $50.00 goes to your host, and $25.50 is the RideJoy service fee.',
    description: 'A plain-language version of the figures, ready to display.',
  })
  summary!: string;

  @ApiPropertyOptional({
    example: 'Moderate',
    description: "The listing's cancellation policy name, for the cancel page.",
  })
  policyLabel?: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'The policy in plain sentences.',
  })
  policyLines?: string[];
}
