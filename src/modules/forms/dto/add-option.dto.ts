import { IsString, IsNotEmpty, MaxLength, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AddOptionDto {
  @ApiProperty({
    description: 'Option value / key — lowercase letters, numbers, underscores',
    example: 'pool_area',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/^[a-z0-9_]+$/, {
    message: 'value must contain only lowercase letters, numbers, and underscores',
  })
  value: string;

  @ApiProperty({ description: 'Display label shown to users', example: 'Pool Area' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  label: string;
}
