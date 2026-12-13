import { IsEmail, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class SendEmailOtpDto {
  @ApiProperty({
    example: 'user@example.com',
    description: 'Email address to send OTP',
  })
  @NormalizeEmail()
  @IsEmail({}, { message: 'Invalid email address' })
  email: string;
}
