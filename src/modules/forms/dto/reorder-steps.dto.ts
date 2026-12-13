import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsString, IsInt } from 'class-validator';

export class ReorderStepDto {
  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Step ID',
  })
  @IsString()
  stepId: string;

  @ApiProperty({ example: 1, description: 'New order' })
  @IsInt()
  newOrder: number;
}

export class ReorderStepsDto {
  @ApiProperty({
    type: [ReorderStepDto],
    description: 'Steps with their new order',
  })
  @IsArray()
  steps: ReorderStepDto[];
}
