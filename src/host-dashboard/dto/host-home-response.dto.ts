import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** One stay or request, trimmed to what the dashboard shows. */
export class HomeStayDto {
  @ApiProperty() bookingId!: string;
  @ApiProperty() status!: string;
  @ApiPropertyOptional({ nullable: true }) riderName!: string | null;
  @ApiPropertyOptional({ nullable: true }) riderPhotoUrl!: string | null;
  @ApiProperty({ type: [String], description: "The rider's horses, by name, in the order they listed them" })
  horseNames!: string[];
  @ApiProperty({ description: 'Horses on the booking (some may be unnamed)' })
  horseCount!: number;
  @ApiProperty() guestCount!: number;
  @ApiPropertyOptional({ nullable: true }) listingTitle!: string | null;
  @ApiPropertyOptional({ nullable: true }) checkInDate!: string | null;
  @ApiPropertyOptional({ nullable: true }) checkOutDate!: string | null;
  @ApiProperty() nights!: number;
  @ApiProperty() isDayUse!: boolean;
  @ApiPropertyOptional({ nullable: true, description: 'Requests only: when the host must answer by' })
  respondBy!: string | null;
}

export class HomeSetupDto {
  @ApiProperty() hasListing!: boolean;
  @ApiProperty() hasLiveListing!: boolean;
  @ApiProperty() hasProfilePhoto!: boolean;
  @ApiProperty({ enum: ['done', 'in_review', 'todo'] }) id!: 'done' | 'in_review' | 'todo';
  @ApiProperty({ enum: ['done', 'started', 'todo'] }) payouts!: 'done' | 'started' | 'todo';
}

export class HomeReviewDto {
  @ApiProperty() rating!: number;
  @ApiProperty() text!: string;
  @ApiPropertyOptional({ nullable: true }) authorName!: string | null;
  @ApiPropertyOptional({ nullable: true }) listingTitle!: string | null;
  @ApiProperty() createdAt!: string;
}

export class HomeMilestonesDto {
  @ApiProperty() horsesWelcomed!: number;
  @ApiProperty() ridersHosted!: number;
  @ApiProperty() statesFrom!: number;
  @ApiPropertyOptional({ nullable: true, description: 'Next badge the host has not earned yet' })
  nextBadge!: string | null;
}

export class HostHomeResponseDto {
  @ApiPropertyOptional({ nullable: true }) firstName!: string | null;
  @ApiPropertyOptional({ nullable: true }) farmName!: string | null;
  @ApiPropertyOptional({ nullable: true }) farmPhotoUrl!: string | null;
  @ApiPropertyOptional({ nullable: true }) city!: string | null;
  @ApiPropertyOptional({ nullable: true }) state!: string | null;
  @ApiPropertyOptional({ nullable: true }) latitude!: number | null;
  @ApiPropertyOptional({ nullable: true }) longitude!: number | null;
  @ApiProperty({ type: HomeSetupDto }) setup!: HomeSetupDto;
  @ApiProperty({ type: [HomeStayDto] }) arrivingToday!: HomeStayDto[];
  @ApiProperty({ type: [HomeStayDto] }) leavingToday!: HomeStayDto[];
  @ApiProperty() stayingNow!: { riders: number; horses: number };
  @ApiProperty({ type: [HomeStayDto] }) upcoming!: HomeStayDto[];
  @ApiProperty({ type: [HomeStayDto] }) requests!: HomeStayDto[];
  @ApiPropertyOptional({ type: HomeReviewDto, nullable: true }) latestReview!: HomeReviewDto | null;
  @ApiProperty({ type: HomeMilestonesDto }) milestones!: HomeMilestonesDto;
  @ApiProperty() earnings!: { earnedThisMonthCents: number; pendingCents: number; lifetimeEarningsCents: number };
  @ApiProperty() listings!: { live: number; drafts: number; missingPhotos: number };
}
