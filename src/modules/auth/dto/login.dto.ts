import {
  IsEmail,
  IsString,
  MinLength,
  Matches,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class LoginDto {
  @ApiPropertyOptional({
    example: 'user@example.com',
    description: 'User email address (required if phone not provided)',
  })
  @ValidateIf((o) => !o.phone)
  @NormalizeEmail()
  @IsEmail({}, { message: 'Invalid email format' })
  email?: string;

  @ApiPropertyOptional({
    example: '+1234567890',
    description:
      'User phone number in E.164 format (required if email not provided)',
  })
  @ValidateIf((o) => !o.email)
  @IsString()
  @Matches(/^\+[1-9]\d{1,14}$/, {
    message: 'Phone number must be in E.164 format (e.g., +1234567890)',
  })
  phone?: string;

  @ApiProperty({ example: 'SecurePass123', description: 'User password' })
  @IsString()
  @MinLength(1, { message: 'Password is required' })
  password: string;
}
