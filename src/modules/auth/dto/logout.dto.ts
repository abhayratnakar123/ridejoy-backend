import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Optional body on `POST /auth/logout`.
 *
 * Identifies the phone being signed out so its push registration goes with the
 * session. Send `device` — the same stable id used at `POST /devices` — and the
 * row is removed even if the FCM token rotated since login. `token` is the
 * fallback for clients that don't track a device id.
 *
 * Everything here is optional so existing clients that post an empty logout body
 * keep working; they just leave the device registered, exactly as before. The
 * global ValidationPipe runs with `forbidNonWhitelisted`, so any other key is a
 * 400 — these two names must match what the app sends.
 */
export class LogoutDto {
  @ApiPropertyOptional({
    description:
      'Stable device id previously sent to POST /devices. Preferred — survives an FCM token rotation.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  device?: string;

  @ApiPropertyOptional({
    description:
      'Current FCM registration token for this device. Used only when `device` is absent.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  token?: string;
}
