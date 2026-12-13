import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

/** Query strings arrive as text, and `Boolean('false')` is true — parse it. */
const toBool = ({ value }: { value: unknown }) =>
  value === 'true' || value === true
    ? true
    : value === 'false' || value === false
      ? false
      : value;

export class RoleQueryDto {
  @ApiPropertyOptional({
    description:
      'Which inbox: notifications addressed to your host side or your traveler side. Role-less notices (e.g. support updates) appear in both. Omit for everything.',
    enum: ['host', 'traveler'],
  })
  @IsOptional()
  @IsIn(['host', 'traveler'])
  role?: 'host' | 'traveler';
}

export class ListNotificationsQueryDto extends RoleQueryDto {
  @ApiPropertyOptional({ description: 'Only unread notifications' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  unreadOnly?: boolean;

  @ApiPropertyOptional({
    description: 'Only important (booking) notifications',
  })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  important?: boolean;

  @ApiPropertyOptional({
    description:
      'Cursor: ISO timestamp of the oldest notification you already have. Returns strictly older ones.',
  })
  @IsOptional()
  @IsDateString()
  before?: string;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
