import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import {
  AdminInsightsService,
  DropoffReport,
  InsightsWindowDays,
  TravelerInsights,
} from './admin-insights.service';
import {
  AdminTravelerActivityService,
  BehaviorReport,
  PEOPLE_METRICS,
  PeopleMetric,
  PeopleResult,
  TravelerTimeline,
} from './admin-traveler-activity.service';

interface AuthedRequest extends Request {
  user: { sub: string };
}

const WINDOWS: Record<string, InsightsWindowDays> = {
  '7': 7,
  '30': 30,
  '90': 90,
  all: null,
};

function windowOf(days: string): InsightsWindowDays {
  if (!(days in WINDOWS)) {
    throw new BadRequestException('days must be 7, 30, 90 or all');
  }
  return WINDOWS[days];
}

/**
 * Read-only traveler insights for the admin console.
 *
 *   GET admin/insights/travelers?days=7|30|90|all   (default 30)
 *   GET admin/insights/travelers/people?metric=…&days=…&facet=…&value=…
 *       — the travelers behind a number on the report
 *   GET admin/insights/travelers/:userId/timeline — one traveler's activity
 *       (audit-logged)
 *   GET admin/insights/behavior?days=… — app activity report
 */
@Controller('admin/insights')
@UseGuards(AdminGuard)
export class AdminInsightsController {
  constructor(
    private readonly svc: AdminInsightsService,
    private readonly activity: AdminTravelerActivityService,
  ) {}

  @Get('dropoff')
  dropoff(@Query('days') days = '30'): Promise<DropoffReport> {
    return this.svc.dropoff(windowOf(days));
  }

  @Get('travelers')
  travelers(@Query('days') days = '30'): Promise<TravelerInsights> {
    return this.svc.travelers(windowOf(days));
  }

  @Get('travelers/people')
  people(
    @Query('metric') metric: string,
    @Query('days') days = '30',
    @Query('facet') facet?: string,
    @Query('value') value?: string,
  ): Promise<PeopleResult> {
    if (!(PEOPLE_METRICS as readonly string[]).includes(metric)) {
      throw new BadRequestException('Unknown metric');
    }
    return this.activity.people(
      metric as PeopleMetric,
      windowOf(days),
      facet?.trim() || null,
      value ?? null,
    );
  }

  @Get('travelers/:userId/timeline')
  timeline(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() req: AuthedRequest,
  ): Promise<TravelerTimeline> {
    return this.activity.timeline(userId, req.user.sub, req.ip ?? null);
  }

  @Get('behavior')
  behavior(@Query('days') days = '30'): Promise<BehaviorReport> {
    return this.activity.behavior(windowOf(days));
  }
}
