import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingResponseDto } from '../../bookings/dto/booking-response.dto';

export class DashboardHostDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true }) firstName!: string | null;
}

export class TomorrowPreviewDto {
  @ApiProperty() guestName!: string;
  @ApiPropertyOptional({ nullable: true }) checkInDate!: string | null;
}

export class EarningsCardDto {
  @ApiProperty({
    description:
      'Net earnings (after host fee) from completed bookings checking out this calendar month (cents)',
  })
  earnedThisMonthCents!: number;
  @ApiProperty({
    description:
      'Earned but not yet withdrawn (cents) — same as availableBalanceCents on GET /host/payouts/balance',
  })
  pendingCents!: number;
  @ApiProperty({
    description:
      'Lifetime net earnings from completed bookings (cents) — same as totalEarnedCents on GET /host/payouts/balance',
  })
  lifetimeEarningsCents!: number;
  @ApiProperty({
    description:
      'Heuristic monthly potential (cents) — base price × 30 × occupancy factor',
  })
  potentialMonthlyCents!: number;
  @ApiProperty() currency!: string;
}

export class OpportunitySearchDto {
  @ApiProperty({
    description: 'Human amenity label (falls back to the raw key)',
  })
  amenity!: string;
  @ApiProperty({
    description: 'Number of nearby searches for this amenity in the window',
  })
  searches!: number;
  @ApiProperty({ description: 'Whether the host already offers this amenity' })
  hasIt!: boolean;
}

export class OpportunityRadarDto {
  @ApiProperty({
    type: [OpportunitySearchDto],
    description: 'Top searched amenities near the host',
  })
  topSearches!: OpportunitySearchDto[];
  @ApiProperty({
    description:
      'Share (%) of nearby amenity-search demand the host already covers',
  })
  searchMatchPct!: number;
  @ApiProperty({
    description:
      'Exposure % unlockable by adding the missing in-demand amenities (100 − match)',
  })
  potentialExposurePct!: number;
  @ApiProperty({
    description:
      'True when there is no nearby search data yet — client should show an empty state',
  })
  dataPending!: boolean;
}

export class RecommendedNextStepDto {
  @ApiProperty() type!: string;
  @ApiProperty() currentPhotos!: number;
  @ApiProperty() targetPhotos!: number;
  @ApiProperty() message!: string;
}

export class VisibilityCardDto {
  @ApiProperty({
    description:
      'Listing/profile views across the host’s properties this week (self-views excluded)',
  })
  profileViews!: number;
  @ApiProperty({
    description: 'Saves (favorites) across the host’s properties this week',
  })
  saves!: number;
  @ApiProperty({ description: '0 until messaging exists' })
  inquiries!: number;
  @ApiProperty({
    description: 'Week-over-week change in views + saves combined (%)',
  })
  deltaPct!: number;
  @ApiProperty({
    description:
      'Always false now that view tracking is live (kept for client compatibility)',
  })
  viewsTrackingPending!: boolean;
}

export class HostScoreCardDto {
  @ApiProperty({ minimum: 0, maximum: 100 }) score!: number;
  @ApiProperty() label!: string;
  @ApiProperty() completenessPct!: number;
  @ApiProperty({ description: 'Average review rating (0 if none)' })
  avgRating!: number;
  @ApiProperty() reviewCount!: number;
}

export class JourneyMilestoneDto {
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ nullable: true }) description!: string | null;
  @ApiPropertyOptional({ nullable: true }) iconUrl!: string | null;
  @ApiProperty() achieved!: boolean;
  @ApiPropertyOptional({ nullable: true }) awardedAt!: string | null;
}

export class HostDashboardResponseDto {
  @ApiProperty({ type: () => DashboardHostDto }) host!: DashboardHostDto;
  @ApiProperty({ type: () => [BookingResponseDto] })
  todaysArrivals!: BookingResponseDto[];
  @ApiProperty() arrivalsCount!: number;
  @ApiPropertyOptional({ type: () => TomorrowPreviewDto, nullable: true })
  tomorrowPreview!: TomorrowPreviewDto | null;
  @ApiProperty({ type: () => EarningsCardDto }) earnings!: EarningsCardDto;
  @ApiProperty({ type: () => OpportunityRadarDto })
  opportunityRadar!: OpportunityRadarDto;
  @ApiPropertyOptional({ type: () => RecommendedNextStepDto, nullable: true })
  recommendedNextStep!: RecommendedNextStepDto | null;
  @ApiProperty({ type: () => VisibilityCardDto })
  visibilityThisWeek!: VisibilityCardDto;
  @ApiProperty({ type: () => HostScoreCardDto }) hostScore!: HostScoreCardDto;
  @ApiProperty({ type: () => [JourneyMilestoneDto] })
  journey!: JourneyMilestoneDto[];
}
