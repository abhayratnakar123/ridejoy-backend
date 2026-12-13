import { ApiProperty } from '@nestjs/swagger';

export class ApiResponseDto<T = any> {
  @ApiProperty({
    description: 'Indicates if the request was successful',
    example: true,
  })
  success: boolean;

  @ApiProperty({
    description: 'Response data',
    required: false,
  })
  data?: T;

  @ApiProperty({
    description: 'Error information (only present when success is false)',
    required: false,
  })
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };

  @ApiProperty({
    description: 'Timestamp of the response',
    example: '2026-04-23T10:00:00.000Z',
  })
  timestamp: string;
}

export class SuccessResponseDto<T = any> {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ description: 'Response data' })
  data: T;

  @ApiProperty({ required: false })
  error?: never;

  @ApiProperty({ example: '2026-04-23T10:00:00.000Z' })
  timestamp: string;
}

export class ErrorResponseDto {
  @ApiProperty({ example: false })
  success: false;

  @ApiProperty({ required: false })
  data?: never;

  @ApiProperty({
    description: 'Error information',
  })
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };

  @ApiProperty({ example: '2026-04-23T10:00:00.000Z' })
  timestamp: string;
}
