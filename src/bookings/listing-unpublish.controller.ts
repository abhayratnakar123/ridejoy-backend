import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ListingUnpublishService } from './listing-unpublish.service';
import {
  UnpublishListingDto,
  UnpublishPreviewDto,
  UnpublishResultDto,
} from './dto/listing-unpublish.dto';

/**
 * Shares the `host/listings` prefix with PropertiesController so the app sees
 * one listings API; it is registered here because the work is cancelling
 * bookings (see ListingUnpublishService).
 */
@ApiTags('Host Listings')
@Controller('host/listings')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ListingUnpublishController {
  constructor(private readonly unpublishService: ListingUnpublishService) {}

  @Get(':id/unpublish-preview')
  @ApiOperation({
    summary: 'What unpublishing this listing would cancel and refund',
    description:
      'Read-only. Feeds the confirmation dialog: the future bookings that would be ' +
      'cancelled, their total refund, and any stay in progress that would be kept.',
  })
  @ApiParam({ name: 'id', description: 'Property UUID' })
  @ApiResponse({ status: 200, type: UnpublishPreviewDto })
  @ApiResponse({ status: 400, description: 'Listing is not published' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async preview(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean; data: UnpublishPreviewDto }> {
    return {
      success: true,
      data: await this.unpublishService.preview(userId, id),
    };
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Unpublish (pause) a listing as its host',
    description:
      'Hides the listing from search immediately. Every future booking and open ' +
      'request is cancelled with a full refund and both parties are emailed. A stay ' +
      'already in progress is kept and runs to check-out. Safe to call again: if some ' +
      'cancellations failed, a second call retries them. Republish with POST :id/publish.',
  })
  @ApiParam({ name: 'id', description: 'Property UUID' })
  @ApiResponse({ status: 200, type: UnpublishResultDto })
  @ApiResponse({ status: 400, description: 'Listing is not published' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async unpublish(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UnpublishListingDto,
  ): Promise<{ success: boolean; data: UnpublishResultDto }> {
    return {
      success: true,
      data: await this.unpublishService.unpublish(userId, id, dto.reason),
    };
  }

  @Post(':id/pause')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Pause a listing but keep every existing booking',
    description:
      'Hides the listing from search and stops new bookings immediately. Nothing is ' +
      'cancelled: upcoming stays, stays in progress and open requests all go ahead. ' +
      'To cancel and refund upcoming stays instead, use POST :id/unpublish. ' +
      'Turn back on with POST :id/publish.',
  })
  @ApiParam({ name: 'id', description: 'Property UUID' })
  @ApiResponse({ status: 200, type: UnpublishResultDto })
  @ApiResponse({ status: 400, description: 'Listing is not published' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async pause(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean; data: UnpublishResultDto }> {
    return {
      success: true,
      data: await this.unpublishService.pauseKeepBookings(userId, id),
    };
  }
}
