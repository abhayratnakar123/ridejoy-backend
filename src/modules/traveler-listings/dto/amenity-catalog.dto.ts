import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AmenityDto {
  @ApiProperty({
    example: 'boxStalls',
    description:
      'Machine key — pass this exact value in GET /traveler/listings?amenities=',
  })
  key!: string;

  @ApiProperty({ example: 'Box stalls' })
  label!: string;

  @ApiPropertyOptional({ example: 'ie: foosball or airhockey' })
  description?: string;
}

export class AmenityGroupDto {
  @ApiProperty({ example: 'horse_amenities' })
  key!: string;

  @ApiProperty({ example: 'Horse Amenities' })
  title!: string;

  @ApiProperty({ type: [AmenityDto] })
  amenities!: AmenityDto[];
}

export class AmenityCatalogResponseDto {
  @ApiProperty({ type: [AmenityGroupDto] })
  groups!: AmenityGroupDto[];

  @ApiProperty({
    example: 96,
    description: 'Total distinct filterable amenity keys',
  })
  total!: number;
}
