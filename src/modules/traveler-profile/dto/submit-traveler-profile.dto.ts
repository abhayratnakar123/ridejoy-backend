import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsEmail,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsBoolean,
  Matches,
  IsNumber,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class EmergencyContactDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  relationship!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  phone!: string;
}

export class SubmitTravelerProfileDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  preferredName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @NormalizeEmail()
  @IsEmail()
  email?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  addressStreet1!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  addressStreet2?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  addressCity!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  addressState!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  addressZipcode!: string;

  @ApiPropertyOptional({ example: '+19876543210' })
  @IsOptional()
  @Matches(/^\+?[1-9]\d{6,14}$/, { message: 'phone must be a valid phone number (e.g. +19876543210)' })
  phone?: string;

  @ApiPropertyOptional({ example: 37.7749, description: 'Address latitude (geocoded by frontend)' })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: -122.4194, description: 'Address longitude (geocoded by frontend)' })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiProperty({ type: [EmergencyContactDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EmergencyContactDto)
  emergencyContacts!: EmergencyContactDto[];

  @ApiProperty({ description: 'User agrees to Terms of Service' })
  @IsBoolean()
  agreeToTerms!: boolean;

  @ApiProperty({ description: 'User agrees to Privacy Policy' })
  @IsBoolean()
  agreeToPrivacy!: boolean;

  @ApiProperty({ description: 'User consents to background check' })
  @IsBoolean()
  agreeToBackgroundCheck!: boolean;
}
