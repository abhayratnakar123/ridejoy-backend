import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/**
 * Get-or-create a thread. Supply `propertyId` (pre-booking inquiry) or
 * `bookingId` (thread about an existing stay). `hostId` alone is accepted for a
 * general thread with a host the traveler has already dealt with.
 *
 * All three resolve to the *same* thread for a given traveler ↔ host pair —
 * there is one conversation per pair, so a guest booking five listings from one
 * business keeps talking in one place. What you pass only sets the thread's
 * current context (which listing / stay it is about).
 */
export class CreateConversationDto {
  @ApiPropertyOptional({
    description:
      'Property the inquiry is about. Sets the thread context; does not open a separate thread per property.',
  })
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiPropertyOptional({ description: 'Booking the thread relates to' })
  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @ApiPropertyOptional({
    description:
      'Host user id — only needed when neither property nor booking is given',
  })
  @IsOptional()
  @IsUUID()
  hostId?: string;

  @ApiPropertyOptional({
    description: 'Optional first message, sent atomically with thread creation',
    maxLength: 4000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  message?: string;

  @ApiPropertyOptional({ description: 'Idempotency key for the first message' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientMessageId?: string;
}
