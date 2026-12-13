import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

export class SetBookingHorsesDto {
  @ApiProperty({
    type: [String],
    description:
      "The rider's own saved horse ids coming on this trip, in order.",
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  savedHorseIds!: string[];
}
