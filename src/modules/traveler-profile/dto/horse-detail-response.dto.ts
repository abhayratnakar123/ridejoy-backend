import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HorseCertificateDto } from '../../../common/dto/horse-certificate.dto';

/**
 * A single saved horse, resolved by its id.
 *
 * Horses are not a table — they live as an untyped jsonb array on
 * `traveler_profiles.horses`, written straight through by the onboarding form
 * with ids the app generates client-side. The keys below are the ones the app
 * actually writes today; anything unrecognised is preserved verbatim under
 * `extra` so a new field on the client doesn't silently vanish from this
 * response before the backend catches up.
 */
export class HorseDetailResponseDto {
  @ApiProperty({ example: '7a4b5b4b-5bf0-408e-9d1b-6b71a5db9759' })
  id!: string;

  @ApiProperty({
    description: 'User id of the traveler this horse belongs to',
  })
  ownerUserId!: string;

  @ApiPropertyOptional({ example: 'Comet' })
  name!: string | null;

  @ApiPropertyOptional({ example: 'Paint Horse' })
  breed!: string | null;

  @ApiPropertyOptional({
    description: 'Free-text breed, set when breed is "Other"',
  })
  breedOther!: string | null;

  @ApiPropertyOptional({ example: 'Gelding' })
  gender!: string | null;

  @ApiPropertyOptional({ example: 'Warmblood' })
  size!: string | null;

  @ApiPropertyOptional({
    example: 'September 28, 2018',
    description:
      'Birthday as the app captured it — a display label, not a date',
  })
  birthdayLabel!: string | null;

  @ApiPropertyOptional({ description: 'Cloudinary URL of the horse photo' })
  photoUri!: string | null;

  @ApiPropertyOptional({
    description: 'True when the traveler has marked the horse as passed away',
  })
  foreverLoved!: boolean | null;

  @ApiProperty({
    type: [HorseCertificateDto],
    description:
      'Documents attached to the horse — Coggins, vaccination records, and anything else. Always present; empty when the horse has none.',
  })
  certificates!: HorseCertificateDto[];

  @ApiPropertyOptional({
    description: 'Any keys the app stored that this DTO does not model yet',
    type: 'object',
    additionalProperties: true,
  })
  extra!: Record<string, unknown> | null;
}
