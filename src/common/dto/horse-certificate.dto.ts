import { ApiPropertyOptional } from '@nestjs/swagger';

/**
 * A document attached to a saved horse — a Coggins test, vaccination records,
 * or anything else the traveler uploads.
 *
 * Declared once and shared by both surfaces that return a horse (the booking
 * snapshot and the horse-by-id endpoint), so the two can never describe the
 * same document differently.
 *
 * Every field is nullable because horses live in untyped jsonb: the app may
 * attach a file with no expiry, or record an expiry before the upload
 * finishes. Dates are returned as the app wrote them rather than parsed, since
 * a bare `YYYY-MM-DD` has no timezone to reconstruct.
 */
export class HorseCertificateDto {
  @ApiPropertyOptional({
    example: 'coggins',
    description:
      'What the document is — "health_certificate" or "vaccination" for the app\'s named uploads, "coggins" and others from the certificates array, but free text',
  })
  type!: string | null;

  @ApiPropertyOptional({
    example: 'https://res.cloudinary.com/dgtnwn1lb/image/upload/v1/coggins.pdf',
    description: 'Where the uploaded document lives',
  })
  uri!: string | null;

  @ApiPropertyOptional({
    example: 'Coggins — Spring 2026',
    description: 'Display label the traveler gave the document',
  })
  name!: string | null;

  @ApiPropertyOptional({ example: '2026-03-01' })
  issuedOn!: string | null;

  @ApiPropertyOptional({
    example: '2027-03-01',
    description:
      'When it stops being valid. A Coggins lasts 6–12 months, so this is what tells a host whether the document is still current.',
  })
  expiresOn!: string | null;

  @ApiPropertyOptional({
    description: 'Any keys on the document this DTO does not model yet',
    type: 'object',
    additionalProperties: true,
  })
  extra!: Record<string, unknown> | null;
}
