import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';

export const AppPlatform = {
  android: 'android',
  ios: 'ios',
} as const;
export type AppPlatform = (typeof AppPlatform)[keyof typeof AppPlatform];

export class AppVersionQueryDto {
  @ApiPropertyOptional({
    enum: AppPlatform,
    description:
      'Send with `currentVersion` to get a ready-made update verdict for this client.',
  })
  @IsOptional()
  @IsEnum(AppPlatform)
  platform?: AppPlatform;

  @ApiPropertyOptional({
    example: '1.2.0',
    description:
      'The version the app is currently running. Dotted numbers, e.g. 1.2.0 or 1.2.',
  })
  @IsOptional()
  @IsString()
  // Build metadata (`1.2.0+45`) and pre-release tags (`1.2.0-beta.1`) are accepted
  // and ignored during comparison — only the numeric core decides the verdict.
  @Matches(/^\d+(\.\d+)*([-+][0-9A-Za-z.-]+)?$/, {
    message: 'currentVersion must look like 1.2.0',
  })
  currentVersion?: string;
}
