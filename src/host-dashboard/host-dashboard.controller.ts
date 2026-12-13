import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HostDashboardService } from './host-dashboard.service';
import { HostDashboardResponseDto } from './dto/host-dashboard-response.dto';
import { HostHomeResponseDto } from './dto/host-home-response.dto';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@ApiTags('Host — Dashboard')
@Controller('host/dashboard')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostDashboardController {
  constructor(private readonly dashboard: HostDashboardService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the composed host dashboard',
    description:
      'Single call backing the host home screen. Arrivals, earnings, saves, host score and journey are live; ' +
      'profile views, inquiries and the Opportunity Radar are stubbed until event tracking / messaging land.',
  })
  @ApiResponse({ status: 200, type: HostDashboardResponseDto })
  async get(
    @CurrentUser('id') hostId: string,
  ): Promise<{ success: boolean; data: HostDashboardResponseDto }> {
    const data = await this.dashboard.getDashboard(hostId);
    return { success: true, data };
  }

  @Get('home')
  @ApiOperation({
    summary: "The website's host home page",
    description:
      'Setup steps left (ID, payouts), arrivals and departures today with horse names, staying-now counts, ' +
      'confirmed arrivals in the next two weeks, requests waiting on the host, the latest kind review, ' +
      'milestones (horses welcomed, riders hosted, home states) and earnings. Returned unwrapped; the global ' +
      'interceptor adds the envelope.',
  })
  @ApiResponse({ status: 200, type: HostHomeResponseDto })
  home(@CurrentUser('id') hostId: string): Promise<HostHomeResponseDto> {
    return this.dashboard.getHome(hostId);
  }

  @Get('earnings')
  @ApiOperation({
    summary: 'Earnings for the website: last 12 months and recent stays, net of the host fee',
  })
  earnings(@CurrentUser('id') hostId: string) {
    return this.dashboard.getEarnings(hostId);
  }

  @Get('photo-gaps')
  @ApiOperation({
    summary: 'Listings with fewer than 5 photos, and how many each needs (for the app’s Quick photos screen)',
  })
  photoGaps(@CurrentUser('id') hostId: string) {
    return this.dashboard.getPhotoGaps(hostId);
  }
}
