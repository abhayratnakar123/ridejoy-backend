import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ReelsService } from './reels.service';
import { ReelFeedQueryDto } from './dto/reel-feed-query.dto';
import { ReelFeedResponseDto } from './dto/reel-response.dto';
import { ReportReelDto } from './dto/report-reel.dto';
import { OptionalJwtAuthGuard } from '../modules/auth/guards/optional-jwt-auth.guard';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@ApiTags('Reels')
@ApiBearerAuth('bearer')
@UseGuards(OptionalJwtAuthGuard)
@Controller('reels')
export class ReelsController {
  constructor(private readonly reels: ReelsService) {}

  @Get()
  @ApiOperation({
    summary: 'Global reels feed (published stay memories containing video)',
    description:
      'Reverse-chronological, keyset-paginated. Send the returned `nextCursor` as `cursor` for the next page; a null `nextCursor` means the end. Auth is optional — signing in only adds `viewerHasLiked`.',
  })
  @ApiOkResponse({ type: ReelFeedResponseDto })
  feed(
    @CurrentUser('id') viewerId: string | null,
    @Query() query: ReelFeedQueryDto,
  ): Promise<ReelFeedResponseDto> {
    return this.reels.feed(viewerId ?? null, query.limit, query.cursor);
  }

  @Post(':id/view')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Record that a reel was watched',
    description:
      'Fire-and-forget. Returns 202 immediately and never fails the caller — a dropped view is not worth an error on a scrolling feed.',
  })
  @ApiParam({ name: 'id', description: 'Memory (reel) UUID' })
  async view(
    @CurrentUser('id') viewerId: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('sessionId') sessionId?: string,
  ): Promise<{ success: boolean }> {
    await this.reels.recordView(id, viewerId ?? null, sessionId);
    return { success: true };
  }
}

// ─── TRAVELER: LIKES, SAVES, REPORTS ─────────────────────────────────────────

@ApiTags('Traveler — Reels')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('traveler/reels')
export class TravelerReelsController {
  constructor(private readonly reels: ReelsService) {}

  // Declared before the `:id/...` routes so a literal segment is never matched
  // as an id.
  @Get('liked')
  @ApiOperation({
    summary: 'Reels I have liked — the favourites tab',
    description:
      'Newest like first, not newest reel first: this is a history of your own taps. Keyset-paginated exactly like the main feed. Reels removed by moderation drop out. A photo-only memory can appear if you liked one outside the reels feed.',
  })
  @ApiOkResponse({ type: ReelFeedResponseDto })
  liked(
    @CurrentUser('id') userId: string,
    @Query() query: ReelFeedQueryDto,
  ): Promise<ReelFeedResponseDto> {
    return this.reels.likedReels(userId, query.limit, query.cursor);
  }

  @Get('saved')
  @ApiOperation({
    summary: 'Reels I have saved — the saved tab',
    description:
      'Newest save first. Saves are private: they are never shown to the author and there is no save count.',
  })
  @ApiOkResponse({ type: ReelFeedResponseDto })
  saved(
    @CurrentUser('id') userId: string,
    @Query() query: ReelFeedQueryDto,
  ): Promise<ReelFeedResponseDto> {
    return this.reels.savedReels(userId, query.limit, query.cursor);
  }

  @Post(':id/like')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Like a reel',
    description:
      'Idempotent — liking twice leaves one like and returns the same count.',
  })
  @ApiParam({ name: 'id', description: 'Memory (reel) UUID' })
  like(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ liked: boolean; likeCount: number }> {
    return this.reels.like(userId, id);
  }

  @Delete(':id/like')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Remove your like from a reel',
    description: 'Idempotent — unliking something you never liked is a no-op.',
  })
  @ApiParam({ name: 'id', description: 'Memory (reel) UUID' })
  unlike(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ liked: boolean; likeCount: number }> {
    return this.reels.unlike(userId, id);
  }

  @Post(':id/save')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Save a reel to your saved tab',
    description:
      'Idempotent. A save is separate from a like — un-liking a reel does not remove it from the saved tab.',
  })
  @ApiParam({ name: 'id', description: 'Memory (reel) UUID' })
  save(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ saved: boolean }> {
    return this.reels.save(userId, id);
  }

  @Delete(':id/save')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Remove a reel from your saved tab',
    description:
      'Idempotent, and works even for a reel that has since been taken down — otherwise it would be stuck in the list.',
  })
  @ApiParam({ name: 'id', description: 'Memory (reel) UUID' })
  unsave(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ saved: boolean }> {
    return this.reels.unsave(userId, id);
  }

  @Post(':id/report')
  // Same reasoning as POST /reports: a human files a handful at most, so the
  // cap is what stops a script flooding the moderation queue.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Report a reel to moderation',
    description:
      'The reported user is the reel author, derived server-side. Lands in the same admin queue as message and user reports. Reporting the same reel twice while the first report is still open returns that report rather than filing a duplicate.',
  })
  @ApiParam({ name: 'id', description: 'Memory (reel) UUID' })
  @ApiResponse({ status: 201, description: 'The stored report' })
  @ApiResponse({ status: 400, description: 'You cannot report your own reel' })
  @ApiResponse({ status: 404, description: 'Reel not found' })
  report(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReportReelDto,
  ) {
    return this.reels.report(userId, id, dto);
  }
}
