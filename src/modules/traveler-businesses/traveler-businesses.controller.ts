import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { BusinessListQueryDto } from './dto/business-list-query.dto';
import { TravelerBusinessesService } from './traveler-businesses.service';

@ApiTags('Traveler — Browse Businesses')
@ApiBearerAuth('bearer')
@Public()
@UseGuards(OptionalJwtAuthGuard)
@Controller('traveler/businesses')
export class TravelerBusinessesController {
  constructor(private readonly service: TravelerBusinessesService) {}

  @Get()
  @ApiOperation({
    summary: 'Browse business profiles',
    description:
      'Public endpoint — auth optional. Returns business profiles that have at least one ' +
      'live listing. Each item includes a listing count and a representative cover image.',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of business profiles' })
  async browse(@Query() dto: BusinessListQueryDto) {
    return this.service.listVerifiedBusinesses(dto);
  }

  @Get(':id/listings')
  @ApiOperation({
    summary: 'List a business profile’s live listings',
    description:
      'Public endpoint — auth optional. When a valid JWT is supplied each listing ' +
      'includes isFavorited. Returns 404 if the business is not found.',
  })
  @ApiParam({ name: 'id', type: String, description: 'Business profile id' })
  @ApiResponse({ status: 200, description: 'The business summary plus its paginated listings' })
  @ApiResponse({ status: 404, description: 'Business not found or not available' })
  async listListings(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: BusinessListQueryDto,
    @Req() req: Request,
  ) {
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    return this.service.getBusinessListings(id, dto, userId);
  }
}
