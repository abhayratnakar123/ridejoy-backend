import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsOptional, IsEnum } from 'class-validator';
import { FormStatus } from '../entities/form.entity';

export class UpdateFormDto {
  @ApiProperty({ example: 'Business Profile Setup', required: false })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiProperty({
    example: 'Complete your business profile to start hosting',
    required: false,
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ enum: FormStatus, example: 'published', required: false })
  @IsOptional()
  @IsEnum(FormStatus)
  status?: FormStatus;
}
