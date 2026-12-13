import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CLIENT_EVENT_TYPES } from '../entities/user-event.entity';

export class ClientEventDto {
  @ApiProperty({ enum: CLIENT_EVENT_TYPES, example: 'screen_view' })
  @IsIn(CLIENT_EVENT_TYPES as unknown as string[])
  type!: string;

  @ApiPropertyOptional({ description: 'When it happened on the phone (ISO).' })
  @IsOptional()
  @IsISO8601()
  at?: string;

  @ApiPropertyOptional({
    description: 'One app visit; a new id after 30 min idle.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sessionId?: string;

  @ApiPropertyOptional({
    description: 'Random id per install (not the device ID).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  deviceId?: string;

  @ApiPropertyOptional({ example: 'property' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  subjectType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({
    description: 'Small payload, e.g. { screen, target }.',
  })
  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;
}

export class ClientEventsBatchDto {
  @ApiProperty({ type: [ClientEventDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ClientEventDto)
  events!: ClientEventDto[];
}
