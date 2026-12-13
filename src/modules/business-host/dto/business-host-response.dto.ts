import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class BusinessAddressDto {
  @ApiPropertyOptional({ example: '123 Business St' })
  street1?: string | null;

  @ApiPropertyOptional({ example: 'Suite 100' })
  street2?: string | null;

  @ApiPropertyOptional({ example: 'San Francisco' })
  city?: string | null;

  @ApiPropertyOptional({ example: 'CA' })
  state?: string | null;

  @ApiPropertyOptional({ example: '94102' })
  zipcode?: string | null;

  @ApiPropertyOptional({ example: 37.7749 })
  latitude?: number | null;

  @ApiPropertyOptional({ example: -122.4194 })
  longitude?: number | null;
}

export class AdditionalContactDto {
  @ApiPropertyOptional({ example: 'Jane Smith' })
  name?: string | null;

  @ApiPropertyOptional({ example: 'Manager' })
  title?: string | null;

  @ApiPropertyOptional({ example: 'jane@acme.com' })
  email?: string | null;

  @ApiPropertyOptional({ example: '+14155556666' })
  phone?: string | null;
}

export class BusinessHostResponseDto {
  @ApiPropertyOptional({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id?: string | null;

  @ApiPropertyOptional({ example: '550e8400-e29b-41d4-a716-446655440000' })
  userId?: string | null;

  @ApiPropertyOptional({
    example: 'business',
    enum: ['individual', 'business', 'non_profit'],
    description: 'Host type set on the user account',
  })
  hostType?: string | null;

  @ApiPropertyOptional({
    example: 'pending',
    enum: ['pending', 'clear', 'consider', 'suspended'],
    description: 'Background check / host approval status',
  })
  status?: string | null;

  @ApiPropertyOptional({
    example: 'draft',
    enum: ['draft', 'completed'],
    description: 'Onboarding form submission status',
  })
  formStatus?: string | null;

  @ApiPropertyOptional({ example: 'Acme Properties LLC' })
  businessName?: string | null;

  @ApiPropertyOptional({ example: '+14155551234' })
  businessPhone?: string | null;

  @ApiPropertyOptional({ example: 'contact@acme.com' })
  businessEmail?: string | null;

  @ApiPropertyOptional({ type: BusinessAddressDto })
  businessAddress?: BusinessAddressDto | null;

  @ApiPropertyOptional({ type: AdditionalContactDto })
  additionalContact?: AdditionalContactDto | null;

  @ApiPropertyOptional({ example: 'John Doe' })
  representativeName?: string | null;

  @ApiPropertyOptional({ example: 'CEO' })
  representativeTitle?: string | null;

  @ApiPropertyOptional({ example: 'john@acme.com' })
  representativeEmail?: string | null;

  @ApiPropertyOptional({ example: '+14155555555' })
  representativePhone?: string | null;

  @ApiPropertyOptional({ example: 'BL-12345' })
  businessLicenseNumber?: string;

  @ApiPropertyOptional({ example: '2027-12-31T00:00:00Z' })
  businessLicenseExpiry?: string;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  businessDocumentUploadedAt?: string;

  @ApiProperty({ example: '2026-04-23T12:00:00Z' })
  termsAcceptedAt?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  termsVersion?: string;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  privacyAcceptedAt?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  privacyVersion?: string;

  @ApiPropertyOptional({ example: '2026-04-23T12:00:00Z' })
  hostAgreementAcceptedAt?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  hostAgreementVersion?: string;

  @ApiProperty({ example: '2026-04-23T12:00:00Z' })
  businessProfileCompletedAt?: string;

  @ApiPropertyOptional({ example: { business_name: 'Acme Properties LLC', max_guests: 10 } })
  formAnswers?: Record<string, any> | null;

  @ApiProperty({ example: '2026-04-23T10:00:00Z' })
  createdAt: string;

  @ApiProperty({ example: '2026-04-23T10:00:00Z' })
  updatedAt: string;
}
