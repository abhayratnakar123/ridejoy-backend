import { ApiProperty } from '@nestjs/swagger';

export class UploadIdDocsResponseDto {
  @ApiProperty({ example: true })
  frontUploaded: boolean;

  @ApiProperty({ example: true })
  backUploaded: boolean;

  @ApiProperty({ example: '2026-04-23T12:00:00Z' })
  uploadedAt: string;

  @ApiProperty({ example: true })
  backgroundCheckTriggered: boolean;
}
