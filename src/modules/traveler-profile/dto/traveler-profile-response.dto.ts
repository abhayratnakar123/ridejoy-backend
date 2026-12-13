import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TravelerProfileResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  userId!: string;

  @ApiPropertyOptional()
  firstName!: string | null;

  @ApiPropertyOptional()
  lastName!: string | null;

  @ApiPropertyOptional()
  preferredName!: string | null;

  @ApiPropertyOptional()
  email!: string | null;

  @ApiPropertyOptional()
  phone!: string | null;

  @ApiPropertyOptional()
  profilePhotoUrl!: string | null;

  @ApiPropertyOptional()
  addressStreet1!: string | null;

  @ApiPropertyOptional()
  addressStreet2!: string | null;

  @ApiPropertyOptional()
  addressCity!: string | null;

  @ApiPropertyOptional()
  addressState!: string | null;

  @ApiPropertyOptional()
  addressZipcode!: string | null;

  @ApiPropertyOptional()
  latitude!: number | null;

  @ApiPropertyOptional()
  longitude!: number | null;

  @ApiPropertyOptional()
  emergencyContacts!: any[] | null;

  @ApiProperty()
  idDocumentsUploaded!: boolean;

  @ApiProperty()
  idVerified!: boolean;

  @ApiPropertyOptional()
  termsAcceptedAt!: string | null;

  @ApiPropertyOptional()
  privacyAcceptedAt!: string | null;

  @ApiPropertyOptional()
  backgroundCheckConsentedAt!: string | null;

  @ApiPropertyOptional()
  profileSubmittedAt!: string | null;

  @ApiPropertyOptional()
  formCompletedAt!: string | null;
}

export class PublicTravelerProfileDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional()
  firstName!: string | null;

  @ApiPropertyOptional()
  lastName!: string | null;

  @ApiPropertyOptional()
  preferredName!: string | null;

  @ApiPropertyOptional()
  profilePhotoUrl!: string | null;

  @ApiProperty({ description: 'Whether the traveler has been ID verified' })
  idVerified!: boolean;

  @ApiPropertyOptional()
  memberSince!: string | null;
}

export class TravelerOnboardingStatusDto {
  @ApiProperty()
  emailVerified!: boolean;

  @ApiProperty()
  phoneVerified!: boolean;

  @ApiProperty()
  basicProfileSubmitted!: boolean;

  @ApiProperty()
  idDocumentsUploaded!: boolean;

  @ApiProperty()
  idVerified!: boolean;

  @ApiProperty()
  agreementsAccepted!: boolean;

  @ApiProperty()
  formCompleted!: boolean;

  @ApiProperty()
  percentComplete!: number;

  @ApiPropertyOptional()
  nextStep!: string | null;
}
