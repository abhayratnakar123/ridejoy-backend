import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

import { NormalizeEmail } from '../../common/decorators/normalize-email.decorator';

export class CreateEarlyAccessSignupDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiProperty()
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ enum: ['traveler', 'host', 'both'] })
  @IsIn(['traveler', 'host', 'both'])
  intent!: 'traveler' | 'host' | 'both';
}
