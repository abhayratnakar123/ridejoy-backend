import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ListingStatus } from '../../../modules/properties/entities/property.entity';

/** `traveler` is a HostType too, but never one an admin sets up a host as. */
export const ADMIN_HOST_TYPES = [
  'individual',
  'business',
  'non_profit',
] as const;
export type AdminHostType = (typeof ADMIN_HOST_TYPES)[number];

export class CreateHostDto {
  @ApiProperty({ example: 'host@example.com' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiPropertyOptional({ example: '+14155551234' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiProperty({ example: 'Jane' })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  firstName!: string;

  @ApiProperty({ example: 'Rider' })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  lastName!: string;

  @ApiProperty({ enum: ADMIN_HOST_TYPES })
  @IsIn(ADMIN_HOST_TYPES)
  hostType!: AdminHostType;

  @ApiPropertyOptional({
    description: 'Email the host a link to set their password',
  })
  @IsOptional()
  @IsBoolean()
  sendInvite?: boolean;
}

export class AdminUpdateHostProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  preferredName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @IsOptional()
  @IsString()
  profilePhotoUrl?: string | null;

  @IsOptional()
  @IsIn(ADMIN_HOST_TYPES)
  hostType?: AdminHostType;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  hostHeadline?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  hostAbout?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressStreet1?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressStreet2?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  addressCity?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  addressState?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  addressZipcode?: string | null;

  @IsOptional()
  @IsNumber()
  addressLatitude?: number | null;

  @IsOptional()
  @IsNumber()
  addressLongitude?: number | null;
}

export class UpsertHostBusinessDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  businessName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  businessPhone?: string | null;

  @IsOptional()
  @IsEmail()
  businessEmail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  businessAddressStreet1?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  businessAddressStreet2?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessAddressCity?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessAddressState?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  businessAddressZipcode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  representativeName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  representativeTitle?: string | null;

  @IsOptional()
  @IsEmail()
  representativeEmail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  representativePhone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessLicenseNumber?: string | null;
}

export class AdminPublishPropertyDto {
  @ApiPropertyOptional({
    description:
      'Required when the host has not passed ID and insurance verification. Recorded in the audit log.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class AdminUnpublishPropertyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}

export class ListAdminPropertiesQueryDto {
  @IsOptional()
  @IsUUID()
  hostId?: string;

  @IsOptional()
  @IsIn(Object.values(ListingStatus))
  status?: ListingStatus;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** E.164, as Twilio needs it — the same rule as `auth/verify-phone/send`. */
const E164 = /^\+[1-9]\d{1,14}$/;

export class SendHostPhoneCodeDto {
  @ApiProperty({
    example: '+15551234567',
    description: 'Phone number in E.164 format',
  })
  @IsString()
  @Matches(E164, {
    message: 'Phone number must be in E.164 format (e.g., +15551234567)',
  })
  phone!: string;
}

export class ConfirmHostPhoneCodeDto {
  @ApiProperty({
    example: '+15551234567',
    description:
      'The number the code was sent to — must match the latest send.',
  })
  @IsString()
  @Matches(E164, {
    message: 'Phone number must be in E.164 format (e.g., +15551234567)',
  })
  phone!: string;

  @ApiProperty({
    example: '123456',
    description: 'The 6-digit code the host read out',
  })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'The code is 6 digits' })
  code!: string;
}
