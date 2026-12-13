import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsBoolean,
  IsInt,
  IsObject,
} from 'class-validator';

export class UpdateFormFieldDto {
  @ApiProperty({ example: 'Business Name', required: false })
  @IsOptional()
  @IsString()
  label?: string;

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

  @ApiProperty({ example: 2, required: false })
  @IsOptional()
  @IsInt()
  fieldOrder?: number;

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
