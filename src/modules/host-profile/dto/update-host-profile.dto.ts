import {
  IsString,
  IsOptional,
  MinLength,
  MaxLength,
  IsIn,
  IsArray,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { US_STATE_CODES } from './us-state-codes';

export class UpdateHostProfileDto {
  @ApiPropertyOptional({
    description: 'First name',
    example: 'John',
    minLength: 1,
    maxLength: 50,
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  firstName?: string;

  @ApiPropertyOptional({
    description: 'Last name',
    example: 'Doe',
    minLength: 1,
    maxLength: 50,
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  lastName?: string;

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

  @ApiPropertyOptional({
    description: 'Address street line 1',
    example: '123 Main St',
    minLength: 1,
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  // @MinLength(1)
  @MaxLength(200)
  addressStreet1?: string;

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

  @ApiPropertyOptional({
    description: 'Address city',
    example: 'San Francisco',
    minLength: 1,
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  // @MinLength(1)
  @MaxLength(100)
  addressCity?: string;

  @ApiPropertyOptional({
    description: 'Address state (2-char US state code)',
    example: 'CA',
  })
  @IsOptional()
  @IsString()
  // @IsIn(US_STATE_CODES, { message: 'Invalid US state code' })
  addressState?: string;

  @ApiPropertyOptional({
    description: 'Host type',
    example: 'business',
  })
  @IsOptional()
  @IsString()
  hostType?: string;

  @ApiPropertyOptional({
    description: 'Address ZIP code',
    example: '94102',
  })
  @IsOptional()
  @IsString()
  addressZipcode?: string;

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

  @ApiPropertyOptional({
    description:
      'User roles to update. "both" is accepted but expanded to ["traveler","host"] server-side; it is never stored as a literal role.',
    example: ['traveler', 'host'],
    enum: ['traveler', 'host', 'both', 'co-host'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsIn(['traveler', 'host', 'both', 'co-host'], { each: true })
  roles?: string[];
}
