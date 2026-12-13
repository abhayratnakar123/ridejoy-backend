import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemoryMedia } from '../../memories/entities/stay-memory.entity';

export class ReelAuthorDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true }) name!: string | null;
  @ApiPropertyOptional({ nullable: true }) profilePhotoUrl!: string | null;
}

export class ReelPropertyDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true }) title!: string | null;
  @ApiPropertyOptional({ nullable: true }) city!: string | null;
  @ApiPropertyOptional({ nullable: true }) state!: string | null;
}

export class ReelDto {
  @ApiProperty() id!: string;

  @ApiPropertyOptional({ nullable: true }) caption!: string | null;

  @ApiProperty({
    isArray: true,
    description:
      "The memory's full media array, video items first. One memory is one reel: a stay with three clips plays as three items in a single reel, it does not become three feed entries.",
  })
  media!: MemoryMedia[];

  @ApiProperty() likeCount!: number;

  @ApiProperty({
    description:
      'Whether the caller has liked this reel. Always false for anonymous viewers.',
  })
  viewerHasLiked!: boolean;

  @ApiProperty({
    description:
      'Whether the caller has saved (bookmarked) this reel. Always false for anonymous viewers. A save is private — nobody else sees it and there is no save count.',
  })
  viewerHasSaved!: boolean;

  @ApiProperty({ type: () => ReelAuthorDto }) author!: ReelAuthorDto;

  @ApiPropertyOptional({ type: () => ReelPropertyDto, nullable: true })
  property!: ReelPropertyDto | null;

  @ApiProperty() createdAt!: Date;
}

export class ReelFeedResponseDto {
  @ApiProperty({ type: () => ReelDto, isArray: true })
  data!: ReelDto[];

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Opaque keyset cursor. Pass back as `cursor` for the next page; null means the end of the feed.',
  })
  nextCursor!: string | null;
}
