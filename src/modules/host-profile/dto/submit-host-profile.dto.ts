import {
  IsString,
  IsOptional,
  IsBoolean,
  MinLength,
  MaxLength,
  IsIn,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { US_STATE_CODES } from './us-state-codes';

export class SubmitHostProfileDto {
  // @ApiProperty({
  //   description: 'Host type selection',
  //   example: 'individual',
  //   enum: ['individual', 'business'],
  // })
  // @IsString()
  // @IsIn(['individual', 'business'])
  // hostType: 'individual' | 'business';

  @ApiProperty({
    description: 'First name',
    example: 'John',
    minLength: 1,
    maxLength: 50,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  firstName: string;

  @ApiProperty({
    description: 'Last name',
    example: 'Doe',
    minLength: 1,
    maxLength: 50,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  lastName: string;

  @ApiPropertyOptional({
    description: 'Preferred name',
    example: 'Johnny',
    maxLength: 50,
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  // @Matches(/^[\p{L}][\p{L}\s'\-\.]{0,49}$/u, {
  //   message:
  //     'Preferred name must contain only letters, spaces, hyphens, apostrophes, and periods',
  // })
  preferredName?: string | null;

  @ApiPropertyOptional({
    description: 'Profile photo URL',
    example: 'https://example.com/profile.jpg',
  })
  @IsOptional()
  @IsString()
  profilePhotoUrl?: string | null;

  @ApiProperty({
    description: 'Address street line 1',
    example: '123 Main St',
    minLength: 1,
    maxLength: 200,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  addressStreet1: string;

  @ApiPropertyOptional({
    description: 'Address street line 2',
    example: 'Apt 4B',
    minLength: 1,
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  // @MinLength(1)
  @MaxLength(200)
  addressStreet2?: string;

  @ApiProperty({
    description: 'Address city',
    example: 'San Francisco',
    minLength: 1,
    maxLength: 100,
  })
  @IsString()
  // @MinLength(1)
  @MaxLength(100)
  addressCity: string;

  @ApiProperty({
    description: 'Address state',
    example: 'CA',
  })
  @IsString()
  addressState: string;

  @ApiProperty({
    description: 'Address ZIP code',
    example: '94102',
  })
  @IsString()
  addressZipcode: string;

  @ApiPropertyOptional({
    description: 'Address latitude',
    example: 37.7749,
  })
  @IsOptional()
  latitude?: number | null;

  @ApiPropertyOptional({
    description: 'Address longitude',
    example: -122.4194,
  })
  @IsOptional()
  longitude?: number | null;

  @ApiPropertyOptional({
    description: 'ID number',
    example: '123456789',
  })
  @IsOptional()
  idNumber?: string | null;

  @ApiPropertyOptional({
    description: 'ID type',
    example: 'passport',
  })
  @IsOptional()
  @IsString()
  idType?: string | null;

  @ApiProperty({
    description: 'Agreement to terms of service',
    example: true,
  })
  @IsBoolean()
  agreedToTerms: true;

  @ApiProperty({
    description: 'Agreement to privacy policy',
    example: true,
  })
  @IsBoolean()
  agreedToPrivacy: true;

  @ApiProperty({
    description: 'Agreement to background check',
    example: true,
  })
  @IsBoolean()
  agreedToBackgroundCheck: true;
}
