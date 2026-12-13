import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsEnum,
  IsInt,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { HostType } from '../../../users/entities/user.entity';
import { FormStatus } from '../entities/form.entity';
import { CreateFormStepDto } from './form-step.dto';

export class CreateFormDto {
  @ApiProperty({
    example: 'business_profile',
    description: 'Unique form identifier',
  })
  @IsString()
  formKey: string;

  @ApiProperty({
    enum: HostType,
    example: 'business',
    description: 'Profile type this form is for',
  })
  @IsEnum(HostType)
  profileType: HostType;

  @ApiProperty({ example: 1, description: 'Form version' })
  @IsInt()
  version: number;

  @ApiProperty({ enum: FormStatus, example: 'draft', required: false })
  @IsOptional()
  @IsEnum(FormStatus)
  status?: FormStatus;

  @ApiProperty({ example: 'Business Profile Setup', description: 'Form title' })
  @IsString()
  title: string;

  @ApiProperty({
    example: 'Complete your business profile to start hosting',
    required: false,
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ type: [CreateFormStepDto], description: 'Form steps' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateFormStepDto)
  steps: CreateFormStepDto[];
}
