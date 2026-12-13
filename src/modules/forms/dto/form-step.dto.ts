import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsInt,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateFormFieldDto } from './form-field.dto';

export class CreateFormStepDto {
  @ApiProperty({ example: 'Basic Information', description: 'Step title' })
  @IsString()
  title: string;

  @ApiProperty({ example: 'Tell us about your business', required: false })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 1, description: 'Order of the step in the form' })
  @IsInt()
  stepOrder: number;

  @ApiProperty({
    example: 25,
    description: 'Progress percentage after completing this step',
    required: false,
  })
  @IsOptional()
  @IsInt()
  progressPercent?: number;

  @ApiProperty({
    type: [CreateFormFieldDto],
    description: 'Fields in this step',
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateFormFieldDto)
  fields: CreateFormFieldDto[];
}
