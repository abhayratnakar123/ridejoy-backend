import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ReviewAuthorDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true }) name!: string | null;
  @ApiPropertyOptional({ nullable: true }) profilePhotoUrl!: string | null;
}

export class ReviewResponseDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({
    nullable: true,
    description: 'Null for host → traveler profile reviews',
  })
  propertyId!: string | null;
  @ApiProperty({ minimum: 1, maximum: 5 }) rating!: number;
  @ApiPropertyOptional({ nullable: true }) text!: string | null;
  @ApiPropertyOptional({ type: [String], nullable: true }) photos!:
    | string[]
    | null;
  @ApiProperty({ type: () => ReviewAuthorDto }) author!: ReviewAuthorDto;
  @ApiPropertyOptional({
    type: () => ReviewAuthorDto,
    description:
      'User the review is about (traveler for host-written reviews, host for traveler-written ones). Included on create responses and the /mine listings.',
  })
  recipient?: ReviewAuthorDto;
  @ApiPropertyOptional({
    nullable: true,
    description: 'Booking this review is tied to',
  })
  bookingId!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiPropertyOptional({
    description:
      'True while the review is hidden until the other side reviews too (or 14 days after checkout). Only the author sees sealed reviews.',
  })
  sealed?: boolean;
  @ApiPropertyOptional({ type: [String], nullable: true })
  stickers?: string[] | null;
}

export class RatingSummaryDto {
  @ApiProperty({ description: 'Number of published reviews' }) count!: number;
  @ApiProperty({
    description: 'Average rating (1-5), 0 if no reviews',
    example: 4.7,
  })
  average!: number;
  @ApiProperty({
    description: 'Count of reviews per star value, keyed 1-5',
    example: { '1': 0, '2': 1, '3': 2, '4': 5, '5': 12 },
  })
  breakdown!: Record<string, number>;
}
