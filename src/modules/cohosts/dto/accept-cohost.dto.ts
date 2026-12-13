import { IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AcceptCoHostDto {
  @ApiProperty({
    example: 'abc123def456',
    description: 'Invitation token',
  })
  @IsString()
  token: string;
}
