import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Expose } from 'class-transformer';

export class ValidateReferralResponseDto {
  @ApiProperty({ example: true })
  @Expose()
  valid!: boolean;

  @ApiPropertyOptional({
    example: 'Riya S.',
    nullable: true,
    description:
      'Display name of the referrer, for a "you were invited by …" confirmation. Null when the code is unknown. Deliberately abbreviated — never a full identity or contact detail.',
  })
  @Expose()
  referrerName!: string | null;

  @ApiPropertyOptional({
    example: 'user',
    enum: ['user', 'partner'],
    nullable: true,
  })
  @Expose()
  referrerType!: 'user' | 'partner' | null;
}

export class ApplyReferralResponseDto {
  @ApiProperty({ example: 'AB7K2PQR' })
  @Expose()
  code!: string;

  @ApiProperty({ example: 'Riya S.', nullable: true })
  @Expose()
  referrerName!: string | null;

  @ApiProperty({ example: 'user', enum: ['user', 'partner'] })
  @Expose()
  referrerType!: 'user' | 'partner';

  @ApiProperty({ example: '2026-07-28T09:12:33.000Z' })
  @Expose()
  appliedAt!: Date;
}

export class MyReferralCodeResponseDto {
  @ApiProperty({
    example: 'AB7K2PQR',
    description: 'The caller’s own shareable referral code.',
  })
  @Expose()
  code!: string;

  @ApiProperty({
    example: false,
    description:
      'True when this call minted the code, false when the user already had one.',
  })
  @Expose()
  created!: boolean;
}
