import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { OptionalJwtAuthGuard } from '../modules/auth/guards/optional-jwt-auth.guard';
import { AnalyticsService } from './analytics.service';
import { ClientEventsBatchDto } from './dto/client-events.dto';

/**
 * Receives the traveler app's activity events (screens, taps, filters,
 * checkout steps). Stored only in RideJoy's own database for the admin
 * traveler insights; no third party sees them. Signed-out visitors are
 * stored without a traveler attached.
 */
@ApiTags('Traveler events')
@Controller('traveler/events')
@UseGuards(OptionalJwtAuthGuard)
export class ClientEventsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Post()
  @Public()
  @HttpCode(202)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Record a batch of app activity events' })
  async record(
    @Body() body: ClientEventsBatchDto,
    @Req() req: Request,
  ): Promise<{ stored: number }> {
    const actorId = (req.user as { id?: string } | undefined)?.id ?? null;
    const stored = await this.analytics.trackClientBatch(actorId, body.events);
    return { stored };
  }
}
