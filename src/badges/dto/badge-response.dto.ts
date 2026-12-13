import { ApiProperty } from '@nestjs/swagger';

export class BadgeProgressDto {
  @ApiProperty({
    example: 2,
    description: 'Current value toward the threshold',
  })
  current!: number;

  @ApiProperty({ example: 3, description: 'Threshold that earns the badge' })
  target!: number;

  @ApiProperty({ example: false })
  earned!: boolean;
}

export class UserBadgeDto {
  @ApiProperty({ example: 'trail_seeker', nullable: true })
  code!: string | null;

  @ApiProperty({ example: 'Trail Seeker' })
  name!: string;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty({ nullable: true, name: 'iconUrl' })
  iconUrl!: string | null;

  @ApiProperty({
    example: 'Guests from 5 unique states',
    nullable: true,
    description:
      "Human-readable earning rule from the client's badge doc. Use this to " +
      'explain locked badges, especially ones with no progress value.',
  })
  earnCriteria!: string | null;

  @ApiProperty({ example: 'traveler', enum: ['traveler', 'host', 'both'] })
  audience!: string;

  @ApiProperty({ example: false })
  earned!: boolean;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  awardedAt!: Date | null;

  @ApiProperty({
    type: BadgeProgressDto,
    nullable: true,
    description: 'Null for already-earned or admin-award-only badges',
  })
  progress!: BadgeProgressDto | null;
}
