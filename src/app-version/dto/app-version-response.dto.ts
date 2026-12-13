import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PlatformVersionDto {
  @ApiProperty({
    example: '1.4.0',
    description: 'Newest version published to the store',
  })
  latestVersion!: string;

  @ApiProperty({
    example: false,
    description:
      'Kill switch — when true every client on this platform must update, regardless of its version.',
  })
  updateRequired!: boolean;

  @ApiPropertyOptional({
    description: 'Store listing to send the user to',
    nullable: true,
  })
  storeUrl!: string | null;

  @ApiPropertyOptional({
    description: 'What changed in the latest version',
    nullable: true,
  })
  releaseNotes!: string | null;
}

export class ClientVersionVerdictDto {
  @ApiProperty({ example: 'android' })
  platform!: string;

  @ApiProperty({ example: '1.2.0', description: 'Version the caller reported' })
  currentVersion!: string;

  @ApiProperty({ description: 'A newer version exists in the store' })
  updateAvailable!: boolean;

  @ApiProperty({
    description:
      'The caller must update before it can keep going. Mirrors the platform kill switch — ' +
      'it does not depend on the version the caller reported.',
  })
  updateRequired!: boolean;
}

export class AppVersionResponseDto {
  @ApiProperty({ type: PlatformVersionDto })
  android!: PlatformVersionDto;

  @ApiProperty({ type: PlatformVersionDto })
  ios!: PlatformVersionDto;

  @ApiPropertyOptional({
    type: ClientVersionVerdictDto,
    nullable: true,
    description:
      'Only present when the caller sends both `platform` and `currentVersion`. ' +
      'Null otherwise — the client is expected to compare the numbers itself.',
  })
  client!: ClientVersionVerdictDto | null;
}
