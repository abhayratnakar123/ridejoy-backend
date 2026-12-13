import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SeasonalDatesDto {
  @ApiProperty({ example: '2026-06-01' })
  startDate: string;

  @ApiProperty({ example: '2026-08-31' })
  endDate: string;

  @ApiPropertyOptional({
    example: true,
    description:
      'Repeat this season every year. When true only the month/day of ' +
      'startDate/endDate matter and the year is ignored, so the listing does ' +
      'not go dark once the window passes. A season may wrap the new year ' +
      '(e.g. Nov 1 → Feb 28). Defaults to true, matching the "for each year" ' +
      'wording on the seasonal availability options; send false for a one-off ' +
      'season pinned to the literal dates. Omitting it keeps the current value.',
  })
  @IsOptional()
  @IsBoolean()
  recurring?: boolean;
}

export class ExperienceSlotDto {
  @ApiProperty({ example: '09:00', description: 'Slot start time, HH:MM' })
  @IsString()
  startTime!: string;

  @ApiProperty({ example: '11:00', description: 'Slot end time, HH:MM' })
  @IsString()
  endTime!: string;

  @ApiProperty({
    example: 6,
    description: 'Maximum number of guests this specific time slot can take.',
  })
  @IsInt()
  @Min(1)
  maxGuests!: number;
}

export class RecurringScheduleDto {
  @ApiProperty({ type: [String], example: ['sunday', 'monday', 'tuesday'] })
  @IsOptional()
  weekdays?: string[];

  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  startTime?: string;

  @ApiPropertyOptional({ example: '17:00' })
  @IsOptional()
  endTime?: string;

  @ApiPropertyOptional({
    type: [ExperienceSlotDto],
    description:
      'Day-experience recurring time slots, each with its own guest capacity. ' +
      'When sent (non-empty), these replace startTime/endTime as the source of ' +
      'truth for this listing\'s bookable time blocks on the chosen weekdays, ' +
      'and a booking is placed against one specific slot rather than the ' +
      'whole-listing guestCapacity/unitsTotal maximum.',
  })
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => ExperienceSlotDto)
  slots?: ExperienceSlotDto[];
}

export class CalendarDatesDto {
  @ApiPropertyOptional({ type: [String], example: ['2026-07-10', '2026-07-11'] })
  @IsOptional()
  dates?: string[];

  @ApiPropertyOptional({ type: SeasonalDatesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SeasonalDatesDto)
  seasonalDates?: SeasonalDatesDto;

  @ApiPropertyOptional({ type: [String], example: ['2026-07-04'] })
  @IsOptional()
  blackoutDates?: string[];

  @ApiPropertyOptional({ type: RecurringScheduleDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RecurringScheduleDto)
  recurringSchedule?: RecurringScheduleDto;
}

export class UpdateCalendarDto {
  @ApiProperty({ type: CalendarDatesDto })
  @ValidateNested()
  @Type(() => CalendarDatesDto)
  calendarDates: CalendarDatesDto;
}
