import {
  IsString,
  IsNotEmpty,
  IsEmail,
  MaxLength,
  Matches,
  IsOptional,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateInsuranceRequestDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiProperty()
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(255)
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  @Matches(/^\+?[\d\s\-().]{7,30}$/, { message: 'Invalid phone number' })
  phoneNumber!: string;

  @ApiPropertyOptional({
    description: 'Optional id of the listing the request came from',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  listingId?: string;
}
