import { ApiProperty } from '@nestjs/swagger';
import { ListingStatus } from '../entities/property.entity';

export class PropertyResponseDto {
  @ApiProperty({ description: 'Property ID' })
  id: string;

  @ApiProperty({ description: 'Owner ID' })
  ownerId: string;

  @ApiProperty({ description: 'Property title' })
  title: string;

  @ApiProperty({ description: 'Property description' })
  description: string | null;

  @ApiProperty({ description: 'Street address' })
  address: string | null;

  @ApiProperty({ description: 'City' })
  city: string | null;

  @ApiProperty({ description: 'State' })
  state: string | null;

  @ApiProperty({ description: 'Zip code' })
  zipcode: string | null;

  @ApiProperty({ description: 'Country' })
  country: string | null;

  @ApiProperty({ description: 'Property status', enum: ListingStatus })
  status: ListingStatus;

  @ApiProperty({ description: 'Created at timestamp' })
  createdAt: string;

  @ApiProperty({ description: 'Updated at timestamp' })
  updatedAt: string;
}

export class PropertyResponseWithWarningDto extends PropertyResponseDto {
  @ApiProperty({
    description: 'Warning message if another user edited recently',
    required: false,
  })
  warning?: string;
}
