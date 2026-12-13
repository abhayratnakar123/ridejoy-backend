import { ApiProperty } from '@nestjs/swagger';
import { HostType } from '../../../users/entities/user.entity';

export class OnboardingStepsDto {
  @ApiProperty({ example: true })
  emailVerified: boolean;

  @ApiProperty({ example: true })
  phoneVerified: boolean;

  @ApiProperty({ example: true })
  basicProfileSubmitted: boolean;

  @ApiProperty({ example: true })
  idDocumentsUploaded: boolean;

  @ApiProperty({ example: false })
  idVerified: boolean;

  @ApiProperty({ example: true })
  agreementsAccepted: boolean;

  @ApiProperty({
    example: 'completed_clear',
    enum: [
      'not_started',
      'pending',
      'processing',
      'completed_clear',
      'completed_consider',
      'suspended',
      'failed',
    ],
  })
  backgroundCheckStatus:
    | 'not_started'
    | 'pending'
    | 'processing'
    | 'completed_clear'
    | 'completed_consider'
    | 'suspended'
    | 'failed';

  @ApiProperty({
    example: 'not_started',
    enum: ['not_started', 'pending', 'enabled', 'disabled', 'restricted'],
  })
  stripeConnectStatus:
    | 'not_started'
    | 'pending'
    | 'enabled'
    | 'disabled'
    | 'restricted';

  @ApiProperty({ example: false })
  taxInfoCollected: boolean;

  @ApiProperty({ example: false, required: false })
  businessProfileSubmitted?: boolean;

  @ApiProperty({ example: false, required: false })
  businessDocumentsUploaded?: boolean;
}

export class OnboardingStatusDto {
  @ApiProperty({ type: OnboardingStepsDto })
  steps: OnboardingStepsDto;

  @ApiProperty({ example: false })
  canPublishListings: boolean;

  @ApiProperty({ example: 'complete_stripe_onboarding', required: false })
  nextStep: string | null;

  @ApiProperty({ example: 75 })
  percentComplete: number;

  @ApiProperty({ example: 'individual', enum: HostType })
  hostType: HostType;
}
