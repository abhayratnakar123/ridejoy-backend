import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CalendarSyncService } from './calendar-sync.service';
import {
  AddCalendarFeedDto,
  AddFarmCalendarFeedDto,
  UpdateCalendarFeedDto,
  UpdateFarmCalendarFeedDto,
} from './dto/calendar-feed.dto';

@ApiTags('Host — Calendar sync')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('host/listings/:propertyId/calendar-sync')
export class CalendarSyncController {
  constructor(private readonly service: CalendarSyncService) {}

  @Get()
  @ApiOperation({
    summary: 'This listing’s RideJoy calendar link and its linked calendars',
  })
  get(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.service.get(userId, propertyId);
  }

  @Post('reset-link')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Replace the RideJoy calendar link (the old one stops working)',
  })
  resetLink(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.service.resetLink(userId, propertyId);
  }

  @Post('feeds')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Link another platform’s calendar (Airbnb, VRBO, Hipcamp, Google…); syncs right away',
  })
  add(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: AddCalendarFeedDto,
  ) {
    return this.service.addFeed(userId, propertyId, dto);
  }

  @Patch('feeds/:feedId')
  @ApiOperation({
    summary: 'Rename a linked calendar or change how much it blocks',
  })
  update(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('feedId', ParseUUIDPipe) feedId: string,
    @Body() dto: UpdateCalendarFeedDto,
  ) {
    return this.service.updateFeed(userId, propertyId, feedId, dto);
  }

  @Delete('feeds/:feedId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unlink a calendar; dates it held open up again' })
  async remove(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('feedId', ParseUUIDPipe) feedId: string,
  ) {
    await this.service.removeFeed(userId, propertyId, feedId);
    return { removed: true };
  }

  @Post('feeds/:feedId/sync')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Read a linked calendar now instead of waiting for the next 30-minute sync',
  })
  sync(
    @CurrentUser('id') userId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('feedId', ParseUUIDPipe) feedId: string,
  ) {
    return this.service.syncNow(userId, propertyId, feedId);
  }
}

/** A host's whole farm on one page: every listing's link, every linked calendar. */
@ApiTags('Host — Calendar sync')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('host/calendar-sync')
export class FarmCalendarSyncController {
  constructor(private readonly service: CalendarSyncService) {}

  @Get()
  @ApiOperation({
    summary:
      'All your listings with their RideJoy calendar links, your farm-wide link, and every linked calendar',
  })
  get(@CurrentUser('id') userId: string) {
    return this.service.farm(userId);
  }

  @Post('reset-link')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Replace the farm-wide calendar link' })
  resetLink(@CurrentUser('id') userId: string) {
    return this.service.resetFarmLink(userId);
  }

  @Post('feeds')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Link another site’s calendar to one or more of your listings; syncs right away',
  })
  add(@CurrentUser('id') userId: string, @Body() dto: AddFarmCalendarFeedDto) {
    return this.service.farmAddFeed(userId, dto);
  }

  @Patch('feeds/:feedId')
  @ApiOperation({
    summary: 'Rename, change which listings it blocks, or how much',
  })
  update(
    @CurrentUser('id') userId: string,
    @Param('feedId', ParseUUIDPipe) feedId: string,
    @Body() dto: UpdateFarmCalendarFeedDto,
  ) {
    return this.service.farmUpdateFeed(userId, feedId, dto);
  }

  @Delete('feeds/:feedId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Unlink a calendar everywhere; the dates it held open up',
  })
  async remove(
    @CurrentUser('id') userId: string,
    @Param('feedId', ParseUUIDPipe) feedId: string,
  ) {
    await this.service.farmRemoveFeed(userId, feedId);
    return { removed: true };
  }

  @Post('feeds/:feedId/sync')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Read a linked calendar now' })
  sync(
    @CurrentUser('id') userId: string,
    @Param('feedId', ParseUUIDPipe) feedId: string,
  ) {
    return this.service.farmSyncNow(userId, feedId);
  }
}

/** The public .ics other platforms import. The token in the name is the only key. */
@ApiTags('Calendar sync — public')
@Controller('calendar')
export class CalendarExportController {
  constructor(private readonly service: CalendarSyncService) {}

  @Get(':file')
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'A listing’s taken dates as an .ics calendar' })
  async export(
    @Param('file') file: string,
    @Res() res: Response,
  ): Promise<void> {
    const ics = await this.service.exportCalendar(file);
    if (!ics) throw new NotFoundException('Calendar not found');
    res
      .status(200)
      .set({
        'content-type': 'text/calendar; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-robots-tag': 'noindex',
      })
      .send(ics);
  }
}
