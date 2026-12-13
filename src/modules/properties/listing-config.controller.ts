import { Controller, Get, Query, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { LISTING_CONFIGS, ListingCategoryConfig } from './listing-config.constants';

@ApiTags('Listing Config')
@Controller('host/listing-config')
export class ListingConfigController {
  @Get()
  @Public()
  @ApiOperation({
    summary: 'Get listing creation config for a category',
    description:
      'Returns the full step/field definition for a listing category. Frontend uses this to render the multi-step form dynamically. Adding new fields only requires updating the config — no frontend code changes needed.',
  })
  @ApiQuery({
    name: 'category',
    required: false,
    enum: ['guest_listing', 'horse_accommodation', 'combined', 'day_experience', 'all_inclusive'],
    description: 'Omit to get all configs',
  })
  @ApiResponse({ status: 200, description: 'Config returned successfully' })
  @ApiResponse({ status: 404, description: 'Unknown category' })
  getConfig(
    @Query('category') category?: string,
  ): ListingCategoryConfig | ListingCategoryConfig[] {
    if (!category) {
      return Object.values(LISTING_CONFIGS);
    }

    const config = LISTING_CONFIGS[category];
    if (!config) {
      throw new NotFoundException(
        `No config found for category "${category}". Valid values: ${Object.keys(LISTING_CONFIGS).join(', ')}`,
      );
    }

    return config;
  }
}
