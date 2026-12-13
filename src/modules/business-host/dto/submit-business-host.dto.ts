import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SubmitBusinessHostDto {
  @ApiProperty({ example: 'Acme Properties LLC' })
  businessName: string;

  @ApiPropertyOptional({ example: '+14155551234' })
  businessPhone?: string;

  @ApiPropertyOptional({ example: 'contact@acme.com' })
  businessEmail?: string;

  @ApiProperty({ example: '123 Business St' })
  businessAddressStreet1: string;

  @ApiPropertyOptional({ example: 'Suite 100' })
  businessAddressStreet2?: string;

  @ApiProperty({ example: 'San Francisco' })
  businessAddressCity: string;

  @ApiProperty({ example: 'CA' })
  businessAddressState: string;

  @ApiProperty({ example: '94102' })
  businessAddressZipcode: string;

  @ApiPropertyOptional({ example: 37.7749 })
  businessAddressLatitude?: number | null;

  @ApiPropertyOptional({ example: -122.4194 })
  businessAddressLongitude?: number | null;

  @ApiProperty({ example: 'John Doe' })
  representativeName: string;

  @ApiPropertyOptional({ example: 'CEO' })
  representativeTitle?: string;

  @ApiProperty({ example: 'john@acme.com' })
  representativeEmail: string;

  @ApiProperty({ example: '+14155555555' })
  representativePhone: string;

  @ApiPropertyOptional({ example: 'BL-12345' })
  businessLicenseNumber?: string;

  @ApiPropertyOptional({ example: '2027-12-31' })
  businessLicenseExpiry?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  termsVersion?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  privacyVersion?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  hostAgreementVersion?: string;

  // Additional contact info fields
  @ApiPropertyOptional({ example: 'Jane Smith' })
  additionalContactName?: string | null;

  @ApiPropertyOptional({ example: 'Manager' })
  additionalContactTitle?: string | null;

  @ApiPropertyOptional({ example: 'jane@acme.com' })
  additionalContactEmail?: string | null;

  @ApiPropertyOptional({ example: '+14155556666' })
  additionalContactPhone?: string | null;
}
