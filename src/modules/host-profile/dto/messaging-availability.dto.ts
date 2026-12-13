import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, Matches } from 'class-validator';

export class SetMessagingAvailabilityDto {
  @ApiProperty({
    example: false,
    description:
      'false marks the host as not available to message for the day; true clears the mark and returns them to the default (available).',
  })
  @IsBoolean()
  available!: boolean;

  @ApiPropertyOptional({
    example: '2026-08-24',
    description:
      "The day the setting applies to, as the host's own local date (YYYY-MM-DD). Send it so the switch lines up with the host's midnight rather than UTC's; omitted, today in UTC is used. Ignored when available is true.",
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date?: string;
}

export class MessagingAvailabilityResponseDto {
  @ApiProperty({
    example: true,
    description: 'Whether the host is currently shown as available to message',
  })
  availableToMessageToday!: boolean;

  @ApiPropertyOptional({
    example: '2026-08-24',
    description:
      'The day an explicit "unavailable" mark applies to, or null when the host has never set one (or it has lapsed and reset itself)',
  })
  unavailableOn!: string | null;
}
