import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';
import { Transform } from 'class-transformer';

export class ApplyReferralDto {
  @ApiProperty({
    example: 'AB7K2PQR',
    description:
      'The referral code of whoever brought this user on. Case-insensitive; surrounding whitespace is trimmed.',
  })
  @Transform(({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(3, 16)
  @Matches(/^[A-Z0-9]+$/, {
    message: 'code must contain only letters and numbers',
  })
  code!: string;
}
