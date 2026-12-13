import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateHostCollectionDto {
  @ApiProperty({ example: 'Ireland 2027', maxLength: 60 })
  @Transform(trim)
  @IsString()
  @Length(1, 60)
  name!: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Listings to put in the new collection.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  propertyIds?: string[];
}

export class UpdateHostCollectionDto {
  @ApiPropertyOptional({ example: 'Summer clinics', maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 60)
  name?: string;

  @ApiPropertyOptional({ example: 2, description: 'Position in the list.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class HostCollectionListingsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  propertyIds!: string[];
}

export class HostCollectionResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() sortOrder!: number;
  @ApiProperty({ type: [String] }) propertyIds!: string[];
  @ApiProperty() count!: number;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}
