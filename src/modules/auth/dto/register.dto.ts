import {
  IsEmail,
  IsString,
  MinLength,
  Matches,
  IsOptional,
  IsDateString,
  ValidateIf,
  IsArray,
  IsIn,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class RegisterDto {
  @ApiPropertyOptional({
    example: 'user@example.com',
    description: 'User email address (required if phone not provided)',
  })
  @IsOptional()
  @ValidateIf((o) => !o.phone)
  @NormalizeEmail()
  @IsEmail({}, { message: 'Invalid email format' })
  email?: string;

  @ApiPropertyOptional({
    example: '+1234567890',
    description:
      'User phone number in E.164 format (required if email not provided)',
  })
  @IsOptional()
  @ValidateIf((o) => !o.email)
  @IsString()
  @Matches(/^\+[1-9]\d{1,14}$/, {
    message: 'Phone number must be in E.164 format (e.g., +1234567890)',
  })
  phone?: string;

  @ApiProperty({
    example: 'SecurePass123',
    description:
      'User password (min 6 chars, at least one letter and one number)',
  })
  @IsString()
  @MinLength(6, { message: 'Password must be at least 6 characters long' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d)/, {
    message: 'Password must contain at least one letter and one number',
  })
  password: string;

  @ApiPropertyOptional({
    example: '2000-01-01',
    description: 'Date of birth (ISO 8601 format)',
  })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiPropertyOptional({ example: 'John', description: 'First name' })
  @IsOptional()
  @IsString()
  firstName?: string;

  @ApiPropertyOptional({ example: 'Doe', description: 'Last name' })
  @IsOptional()
  @IsString()
  lastName?: string;

  @ApiPropertyOptional({
    example: ['traveler'],
    description: 'User roles (traveler, host, or both and co-host)',
    enum: ['traveler', 'host', 'both', 'co-host'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsIn(['traveler', 'host', 'both', 'co-host'], { each: true })
  roles?: string[];

  @ApiPropertyOptional({
    example: 'eyJhbGci...',
    description:
      'Pre-verification token returned by POST /auth/verify-email/confirm',
  })
  @IsOptional()
  @IsString()
  emailVerifyToken?: string;

  @ApiPropertyOptional({
    example: 'eyJhbGci...',
    description:
      'Pre-verification token returned by POST /auth/verify-phone/confirm',
  })
  @IsOptional()
  @IsString()
  phoneVerifyToken?: string;

  @ApiPropertyOptional({
    example: 'AB7K2PQR',
    description:
      'Referral code of the user who referred this signup. Case-insensitive. Ignored if unknown or self-referral — never blocks registration.',
  })
  @IsOptional()
  @IsString()
  referralCode?: string;
}
