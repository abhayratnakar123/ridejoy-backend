import { IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class VerifyEmailDto {
  @ApiProperty({
    example: 'abc123xyz456',
    description: 'Email verification token',
  })
  @IsString()
  @MinLength(1, { message: 'Token is required' })
  token: string;
}
