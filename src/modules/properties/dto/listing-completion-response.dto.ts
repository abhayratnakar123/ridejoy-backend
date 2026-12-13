import { ApiProperty } from '@nestjs/swagger';

export class CompletionSection {
  @ApiProperty({ example: 'amenities' })
  key: string;

  @ApiProperty({ example: 'Amenities' })
  label: string;

  @ApiProperty({ example: 5 })
  earned: number;

  @ApiProperty({ example: 5 })
  max: number;

  @ApiProperty({ example: true })
  complete: boolean;

  @ApiProperty({ type: [String], example: [] })
  missingFields: string[];
}

export class ListingCompletionResponseDto {
  @ApiProperty({ description: 'Completion percentage out of 100', example: 85 })
  percentage: number;

  @ApiProperty({ description: 'Status label: Excellent, Good, or Needs improvement', example: 'Excellent' })
  status: string;

  @ApiProperty({ description: 'Top-level list of incomplete section keys', type: [String], example: ['rules', 'media'] })
  missingFields: string[];

  @ApiProperty({ description: 'Per-section breakdown with earned points and missing sub-fields', type: [CompletionSection] })
  sections: CompletionSection[];
}
