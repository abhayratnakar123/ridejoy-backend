import { IsEmail, IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class VerifyEmailOtpDto {
  @ApiProperty({
    example: 'user@example.com',
    description: 'Email address',
  })
  @NormalizeEmail()
  @IsEmail({}, { message: 'Invalid email address' })
  email: string;

  @ApiProperty({
    example: '123456',
    description: 'OTP code sent to email',
  })
  @IsString()
  @MinLength(1, { message: 'OTP is required' })
  otp: string;
}
