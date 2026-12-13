import { IsString, IsEmail, IsOptional, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class InviteCoHostDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'Business ID to invite co-host to',
  })
  @IsUUID()
  businessId: string;

  @ApiProperty({
    example: 'cohost@example.com',
    description: 'Email address of the co-host to invite',
  })
  @NormalizeEmail()
  @IsEmail()
  email: string;

  @ApiPropertyOptional({
    example: 'Property Manager',
    description: 'Optional role label for the co-host',
  })
  @IsOptional()
  @IsString()
  roleLabel?: string;
}
