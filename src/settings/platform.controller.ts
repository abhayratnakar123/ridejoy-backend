import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PlatformSettingsService } from './platform-settings.service';
import { Public } from '../common/decorators/public.decorator';

/**
 * Public, unauthenticated read of platform-wide settings the frontend needs
 * before/while building a price (e.g. on a listing page before login).
 */
@ApiTags('Platform')
@Controller('platform')
export class PlatformController {
  constructor(private readonly settings: PlatformSettingsService) {}

  @Get('fees')
  @Public()
  @ApiOperation({
    summary: 'Get current marketplace fees',
    description:
      'Returns the traveler service fee and host service fee, each as a percentage. ' +
      'Public — the frontend uses these to render price breakdowns.',
  })
  @ApiResponse({ status: 200, description: 'Current fees' })
  async getFees() {
    const fees = await this.settings.getFees();
    return { success: true, data: fees };
  }
}
