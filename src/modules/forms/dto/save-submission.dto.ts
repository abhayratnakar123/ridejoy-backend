import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsObject, IsInt, IsOptional, IsUUID } from 'class-validator';

export class SaveSubmissionDto {
  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Form ID',
  })
  @IsString()
  formId: string;

  @ApiProperty({
    example: { business_name: 'My Business' },
    description: 'Form answers as JSON',
  })
  @IsObject()
  answers: any;

  @ApiProperty({
    example: 2,
    description: 'Current step number',
    required: false,
  })
  @IsOptional()
  @IsInt()
  currentStep?: number;

  @ApiPropertyOptional({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'Business ID to associate this form submission with',
  })
  @IsOptional()
  @IsUUID()
  businessId?: string;
}
