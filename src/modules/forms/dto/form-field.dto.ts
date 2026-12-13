import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsBoolean,
  IsOptional,
  IsObject,
  IsInt,
} from 'class-validator';

export class CreateFormFieldDto {
  @ApiProperty({
    example: 'business_name',
    description: 'Unique field identifier',
  })
  @IsString()
  fieldKey: string;

  @ApiProperty({
    example: 'text',
    description:
      'Field type (text, number, checkbox_group, toggle_group, file, etc.)',
  })
  @IsString()
  type: string;

  @ApiProperty({ example: 'Business Name', description: 'Field label' })
  @IsString()
  label: string;

  @ApiProperty({ example: 'Enter your business name', required: false })
  @IsOptional()
  @IsString()
  placeholder?: string;

  @ApiProperty({ example: 'This will be displayed to guests', required: false })
  @IsOptional()
  @IsString()
  helpText?: string;

  @ApiProperty({ example: true, required: false })
  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @ApiProperty({ example: 1, description: 'Order within the step' })
  @IsInt()
  fieldOrder: number;

  @ApiProperty({
    example: [{ value: 'option1', label: 'Option 1' }],
    required: false,
  })
  @IsOptional()
  options?: any;

  @ApiProperty({ example: { min: 1, max: 100 }, required: false })
  @IsOptional()
  @IsObject()
  validations?: any;

  @ApiProperty({
    example: { field: 'previous_field', value: 'yes' },
    required: false,
  })
  @IsOptional()
  @IsObject()
  visibleIf?: any;

  @ApiProperty({ example: { category: 'contact' }, required: false })
  @IsOptional()
  @IsObject()
  metadata?: any;
}
