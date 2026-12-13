import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { DevicePlatform } from '../entities/device-token.entity';

export class RegisterDeviceDto {
  @ApiProperty({
    description: 'FCM registration token from the Firebase SDK on the device.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  token!: string;

  @ApiProperty({ enum: DevicePlatform })
  @IsEnum(DevicePlatform)
  platform!: DevicePlatform;

  /**
   * Optional only so older clients keep working — the app always sends it, and
   * without it a rotated token leaves a stale row behind. The global
   * ValidationPipe runs with `forbidNonWhitelisted`, so this field must be
   * declared here or the app's request is rejected outright with a 400.
   */
  @ApiPropertyOptional({
    description:
      'Stable device id from the app, used to keep exactly one token row per ' +
      'physical device. Strongly recommended.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  device?: string;
}
