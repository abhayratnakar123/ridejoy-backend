import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../auth/admin.guard';
import { AttentionService } from './attention.service';
import { FeedService } from './feed.service';
import { NowService } from './now.service';
import { HealthService } from './health.service';
import { TrendService } from './trend.service';

@Controller('admin/dashboard')
@UseGuards(AdminGuard)
export class AdminDashboardController {
  constructor(
    private readonly attentionService: AttentionService,
    private readonly feedService: FeedService,
    private readonly nowService: NowService,
    private readonly healthService: HealthService,
    private readonly trendService: TrendService,
  ) {}

  @Get('attention')
  attention() {
    return this.attentionService.groups();
  }

  /** `limit` is clamped: it multiplies across nine source queries. */
  @Get('feed')
  feed(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 4;
    const safe = Number.isFinite(parsed)
      ? Math.min(Math.max(Math.floor(parsed), 1), 20)
      : 4;
    return this.feedService.items(safe);
  }

  @Get('now')
  now() {
    return this.nowService.snapshot();
  }

  @Get('health')
  health() {
    return this.healthService.snapshot();
  }

  /** `days` is clamped, not merely validated. It reaches a generate_series,
   *  so an unbounded value (?days=1e9 passes both isFinite and > 0) builds a
   *  billion-row series LEFT JOINed to bookings and pins a backend on a pool
   *  the whole API shares. A year is well past any dashboard's use for it. */
  @Get('trend')
  async trend(@Query('days') days?: string) {
    const parsed = days ? Number(days) : 30;
    const safe =
      Number.isFinite(parsed) && parsed > 0
        ? Math.min(Math.floor(parsed), 365)
        : 30;
    const data = await this.trendService.series(safe);
    return { data };
  }
}
