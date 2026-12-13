import { ApiProperty } from '@nestjs/swagger';

export class UploadImageResponseDto {
  @ApiProperty({
    example:
      'https://res.cloudinary.com/ridejoy/image/upload/v1234567890/sample.jpg',
  })
  url: string;

  @ApiProperty({ example: 'ridejoy/forms/abc123' })
  publicId: string;

  @ApiProperty({
    example:
      'https://res.cloudinary.com/ridejoy/image/upload/v1234567890/sample.jpg',
  })
  secureUrl: string;

  @ApiProperty({ example: 1920, required: false })
  width?: number;

  @ApiProperty({ example: 1080, required: false })
  height?: number;

  @ApiProperty({ example: 'jpg' })
  format: string;

  @ApiProperty({ example: 102400 })
  bytes: number;
}
