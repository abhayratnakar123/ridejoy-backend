import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { CreateHostReviewDto } from './dto/create-host-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
import { RatingSummaryDto, ReviewResponseDto } from './dto/review-response.dto';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

// ─── PUBLIC: PROPERTY REVIEWS ────────────────────────────────────────────────

@ApiTags('Reviews')
@Controller('properties/:propertyId/reviews')
export class PropertyReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiOperation({ summary: 'List published reviews for a property' })
  @ApiParam({ name: 'propertyId', description: 'Property UUID' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, description: 'Paginated reviews' })
  list(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.reviews.listForProperty(
      propertyId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get('summary')
  @ApiOperation({
    summary: 'Get rating summary (average + star breakdown) for a property',
  })
  @ApiParam({ name: 'propertyId', description: 'Property UUID' })
  @ApiResponse({ status: 200, type: RatingSummaryDto })
  summary(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ): Promise<RatingSummaryDto> {
    return this.reviews.summaryForProperty(propertyId);
  }
}

// ─── PUBLIC: USER PROFILE REVIEWS (host & traveler) ─────────────────────────

@ApiTags('Reviews')
@Controller('users/:userId/reviews')
export class UserReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiOperation({
    summary: 'List published reviews received by a user',
    description:
      "Powers the reviews section of both profile screens. For a host these are the property reviews travelers left; for a traveler they are the hosts' reviews of that traveler (propertyId is null on those).",
  })
  @ApiParam({ name: 'userId', description: 'User UUID (host or traveler)' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, description: 'Paginated reviews' })
  list(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.reviews.listForUser(
      userId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get('summary')
  @ApiOperation({
    summary: 'Get rating summary (average + star breakdown) for a user',
  })
  @ApiParam({ name: 'userId', description: 'User UUID (host or traveler)' })
  @ApiResponse({ status: 200, type: RatingSummaryDto })
  summary(
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<RatingSummaryDto> {
    return this.reviews.summaryForUser(userId);
  }
}

// ─── HOST: REVIEW TRAVELERS ──────────────────────────────────────────────────

@ApiTags('Host — Reviews')
@Controller('host/reviews')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post()
  @ApiOperation({
    summary: 'Review a traveler who stayed at your property',
    description:
      'Requires a completed booking on one of your properties. One review per booking. The review appears on the traveler’s public profile.',
  })
  @ApiResponse({ status: 201, type: ReviewResponseDto })
  @ApiResponse({
    status: 403,
    description: 'Not your booking or stay not completed',
  })
  @ApiResponse({ status: 404, description: 'Booking not found' })
  @ApiResponse({ status: 409, description: 'Already reviewed this booking' })
  async create(
    @CurrentUser('id') hostId: string,
    @Body() dto: CreateHostReviewDto,
  ): Promise<{ success: boolean; data: ReviewResponseDto }> {
    const data = await this.reviews.createForTraveler(hostId, dto);
    return { success: true, data };
  }

  @Get('to-write')
  @ApiOperation({
    summary: 'Riders the host can still review',
    description:
      'Completed stays from the last 30 days on your properties that you have not reviewed yet.',
  })
  toWrite(@CurrentUser('id') hostId: string) {
    return this.reviews.toWriteForHost(hostId);
  }

  @Get('mine')
  @ApiOperation({ summary: 'List reviews written by the current host' })
  @ApiResponse({ status: 200, type: [ReviewResponseDto] })
  listMine(@CurrentUser('id') hostId: string): Promise<ReviewResponseDto[]> {
    return this.reviews.listMine(hostId);
  }

  @Patch(':reviewId')
  @ApiOperation({
    summary: 'Update a traveler review you wrote',
    description:
      'Only the author can edit. Any of rating, text, photos may be sent; omitted fields are left unchanged.',
  })
  @ApiParam({ name: 'reviewId', description: 'Review UUID' })
  @ApiResponse({ status: 200, type: ReviewResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Nothing to update or review not editable',
  })
  @ApiResponse({ status: 403, description: 'Not the author' })
  @ApiResponse({ status: 404, description: 'Review not found' })
  async update(
    @CurrentUser('id') hostId: string,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() dto: UpdateReviewDto,
  ): Promise<{ success: boolean; data: ReviewResponseDto }> {
    const data = await this.reviews.update(hostId, reviewId, dto);
    return { success: true, data };
  }

  @Delete(':reviewId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a traveler review you wrote' })
  @ApiParam({ name: 'reviewId', description: 'Review UUID' })
  @ApiResponse({
    status: 200,
    schema: { example: { success: true, message: 'Review deleted' } },
  })
  @ApiResponse({ status: 403, description: 'Not the author' })
  @ApiResponse({ status: 404, description: 'Review not found' })
  async remove(
    @CurrentUser('id') hostId: string,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
  ): Promise<{ success: boolean; message: string }> {
    await this.reviews.remove(hostId, reviewId);
    return { success: true, message: 'Review deleted' };
  }
}

// ─── TRAVELER: WRITE / MY REVIEWS ────────────────────────────────────────────

@ApiTags('Traveler — Reviews')
@Controller('traveler/reviews')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class TravelerReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post()
  @ApiOperation({
    summary: 'Leave a review for a stay you completed',
    description:
      'Reviews are per-booking: pass the completed bookingId. Each completed ' +
      'stay can be reviewed once, so a repeat guest can review every stay at ' +
      'the same property.',
  })
  @ApiResponse({ status: 201, type: ReviewResponseDto })
  @ApiResponse({
    status: 403,
    description: 'Not your booking / stay not completed',
  })
  @ApiResponse({ status: 409, description: 'Already reviewed this stay' })
  async create(
    @CurrentUser('id') travelerId: string,
    @Body() dto: CreateReviewDto,
  ): Promise<{ success: boolean; data: ReviewResponseDto }> {
    const data = await this.reviews.create(travelerId, dto);
    return { success: true, data };
  }

  @Get('mine')
  @ApiOperation({ summary: 'List reviews written by the current traveler' })
  @ApiResponse({ status: 200, type: [ReviewResponseDto] })
  listMine(
    @CurrentUser('id') travelerId: string,
  ): Promise<ReviewResponseDto[]> {
    return this.reviews.listMine(travelerId);
  }

  @Patch(':reviewId')
  @ApiOperation({
    summary: 'Update a review you wrote',
    description:
      'Only the author can edit. Any of rating, text, photos may be sent; omitted fields are left unchanged.',
  })
  @ApiParam({ name: 'reviewId', description: 'Review UUID' })
  @ApiResponse({ status: 200, type: ReviewResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Nothing to update or review not editable',
  })
  @ApiResponse({ status: 403, description: 'Not the author' })
  @ApiResponse({ status: 404, description: 'Review not found' })
  async update(
    @CurrentUser('id') travelerId: string,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body() dto: UpdateReviewDto,
  ): Promise<{ success: boolean; data: ReviewResponseDto }> {
    const data = await this.reviews.update(travelerId, reviewId, dto);
    return { success: true, data };
  }

  @Delete(':reviewId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a review you wrote' })
  @ApiParam({ name: 'reviewId', description: 'Review UUID' })
  @ApiResponse({
    status: 200,
    schema: { example: { success: true, message: 'Review deleted' } },
  })
  @ApiResponse({ status: 403, description: 'Not the author' })
  @ApiResponse({ status: 404, description: 'Review not found' })
  async remove(
    @CurrentUser('id') travelerId: string,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
  ): Promise<{ success: boolean; message: string }> {
    await this.reviews.remove(travelerId, reviewId);
    return { success: true, message: 'Review deleted' };
  }
}
