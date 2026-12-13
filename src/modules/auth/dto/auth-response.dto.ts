import { Expose, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TravelerProfile } from '../../traveler-profile/entities/traveler-profile.entity';
import { InsuranceDto } from '../../host-profile/dto/host-profile-response.dto';

export class UserResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @Expose()
  id!: string;

  @ApiProperty({ example: 'user@example.com' })
  @Expose()
  email!: string;

  @ApiProperty({ example: '+1234567890' })
  @Expose()
  phone!: string;

  @ApiProperty({ example: ['traveler'], type: [String] })
  @Expose()
  roles!: string[];

  @ApiPropertyOptional({
    example: 'AB7K2PQR',
    nullable: true,
    description:
      "The user's own shareable referral code, or null if none is assigned yet.",
  })
  @Expose()
  referralCode?: string | null;

  @ApiProperty({ example: 'John', required: false })
  @Expose()
  firstName?: string;

  @ApiProperty({ example: 'Doe', required: false })
  @Expose()
  lastName?: string;

  @ApiProperty({ example: 'https://example.com/photo.jpg', required: false })
  @Expose()
  profilePhotoUrl?: string;

  @ApiProperty({ example: 'New York', required: false })
  @Expose()
  locationCity?: string;

  @ApiProperty({ example: 'NY', required: false })
  @Expose()
  locationState?: string;

  @ApiProperty({ example: true })
  @Expose()
  emailVerified!: boolean;

  @ApiProperty({ example: true })
  @Expose()
  phoneVerified!: boolean;

  @ApiProperty({ example: false })
  @Expose()
  idVerified!: boolean;

  @ApiPropertyOptional({
    example: 'pending',
    enum: ['pending', 'approved', 'rejected', 're_uploaded'],
    description:
      'Status of the latest ID verification submission. Null when no ID has been submitted.',
  })
  @Expose()
  idVerificationStatus?: string | null;

  @ApiProperty({ example: 'pending', required: false })
  @Expose()
  checkrStatus?: string;

  @ApiProperty({ example: 'I love horses!', required: false })
  @Expose()
  about?: string;

  @ApiProperty({ example: 'individual', required: false })
  @Expose()
  hostType?: string;

  @ApiProperty({ example: 'Horse lover since 2020', required: false })
  @Expose()
  hostHeadline?: string;

  @ApiProperty({ example: 'I have 5 horses...', required: false })
  @Expose()
  hostAbout?: string;

  @ApiProperty({ example: '2024-01-01T00:00:00Z', required: false })
  @Expose()
  hostSince?: Date;

  @ApiProperty({ example: '2024-01-01T00:00:00Z', required: false })
  @Expose()
  travelerSince?: Date;

  @ApiProperty({ example: false })
  @Expose()
  suspended!: boolean;

  @ApiProperty({ example: '2024-01-01T00:00:00Z' })
  @Expose()
  createdAt!: Date;

  @ApiProperty({ example: '2024-01-01T00:00:00Z' })
  @Expose()
  updatedAt!: Date;

  @ApiProperty({ type: () => TravelerProfile, required: false })
  @Expose()
  @Type(() => TravelerProfile)
  travelerProfile?: TravelerProfile;

  @ApiPropertyOptional({
    type: InsuranceDto,
    nullable: true,
    description:
      "Host's insurance details (sourced from the business profile). Null when no business profile exists.",
  })
  @Expose()
  @Type(() => InsuranceDto)
  insurance?: InsuranceDto | null;
}

export class AuthResponseDto {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'JWT access token',
  })
  accessToken!: string;

  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'Refresh token',
  })
  refreshToken!: string;

  @ApiProperty({ type: UserResponseDto, description: 'User information' })
  user!: UserResponseDto;
}
