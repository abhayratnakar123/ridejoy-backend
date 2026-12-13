import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemoryMedia } from '../entities/stay-memory.entity';

export class MemoryAuthorDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true }) name!: string | null;
  @ApiPropertyOptional({ nullable: true }) profilePhotoUrl!: string | null;
}

export class MemoryResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() propertyId!: string;
  @ApiPropertyOptional({
    nullable: true,
    description:
      'The stay this memory belongs to. Null only on legacy rows created before memories became per-booking.',
  })
  bookingId!: string | null;
  @ApiPropertyOptional({ nullable: true }) caption!: string | null;
  @ApiProperty({ isArray: true }) media!: MemoryMedia[];
  @ApiProperty() likeCount!: number;
  @ApiProperty({ type: () => MemoryAuthorDto }) author!: MemoryAuthorDto;
  @ApiProperty() createdAt!: Date;
}
