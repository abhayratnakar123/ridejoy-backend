import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Req,
  Headers,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { Request } from 'express';
import { PayoutsService } from './payouts.service';
import { RequestPayoutDto } from './dto/request-payout.dto';
import { PayoutResponseDto } from './dto/payout-response.dto';
import { BalanceResponseDto } from './dto/balance-response.dto';
import { ConnectStatusResponseDto } from './dto/connect-status-response.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';

// ─── HOST PAYOUT CONTROLLER ──────────────────────────────────────────────────

@ApiTags('Host — Payouts')
@Controller('host/payouts')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostPayoutsController {
  constructor(private readonly payoutsService: PayoutsService) {}

  @Get('connect-status')
  @ApiOperation({ summary: 'Get Stripe Connect account status' })
  @ApiResponse({ status: 200, type: ConnectStatusResponseDto })
  async getConnectStatus(
    @CurrentUser('id') hostId: string,
  ): Promise<{ success: boolean; data: ConnectStatusResponseDto }> {
    const data = await this.payoutsService.getConnectStatus(hostId);
    return { success: true, data };
  }

  @Post('onboard')
  @ApiOperation({
    summary: 'Start Stripe Connect onboarding',
    description:
      'Creates a Stripe Express account (if not already created) and returns a one-time ' +
      'hosted onboarding URL. Redirect the host to this URL — Stripe collects their bank ' +
      'details and identity. After completion Stripe calls the connect webhook to update status.',
  })
  @ApiResponse({ status: 201, schema: { example: { success: true, data: { url: 'https://connect.stripe.com/...' } } } })
  async startOnboarding(
    @CurrentUser('id') hostId: string,
  ): Promise<{ success: boolean; data: { url: string } }> {
    const data = await this.payoutsService.createOnboardingLink(hostId);
    return { success: true, data };
  }

  @Get('onboard/refresh')
  @ApiOperation({
    summary: 'Get a fresh onboarding link',
    description: 'Onboarding links expire after a few minutes. Call this to get a new one.',
  })
  @ApiResponse({ status: 200, schema: { example: { success: true, data: { url: 'https://connect.stripe.com/...' } } } })
  async refreshOnboarding(
    @CurrentUser('id') hostId: string,
  ): Promise<{ success: boolean; data: { url: string } }> {
    const data = await this.payoutsService.refreshOnboardingLink(hostId);
    return { success: true, data };
  }

  @Get('balance')
  @ApiOperation({
    summary: 'Get available payout balance',
    description:
      'Returns total earned (from completed bookings), total already paid out, and ' +
      'the current available balance the host can withdraw.',
  })
  @ApiResponse({ status: 200, type: BalanceResponseDto })
  async getBalance(
    @CurrentUser('id') hostId: string,
  ): Promise<{ success: boolean; data: BalanceResponseDto }> {
    const data = await this.payoutsService.getBalance(hostId);
    return { success: true, data };
  }

  @Post('request')
  @ApiOperation({
    summary: 'Request a payout',
    description:
      'Triggers a Stripe Transfer of the specified amount from the platform account to the ' +
      "host's Connect account. The host can withdraw any amount up to their available balance. " +
      'Requires stripeConnectStatus = "enabled".',
  })
  @ApiResponse({ status: 201, type: PayoutResponseDto })
  @ApiResponse({ status: 400, description: 'Connect not enabled / amount exceeds balance' })
  @ApiResponse({ status: 409, description: 'Another payout already in progress' })
  async requestPayout(
    @CurrentUser('id') hostId: string,
    @Body() dto: RequestPayoutDto,
  ): Promise<{ success: boolean; data: PayoutResponseDto }> {
    const data = await this.payoutsService.requestPayout(hostId, dto.amountCents);
    return { success: true, data };
  }

  @Get()
  @ApiOperation({ summary: 'Get payout history' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, description: 'Paginated payout history' })
  async getPayoutHistory(
    @CurrentUser('id') hostId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.payoutsService.getPayoutHistory(
      hostId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }
}

// ─── STRIPE CONNECT WEBHOOK CONTROLLER ──────────────────────────────────────

@ApiTags('Stripe Webhooks')
@Controller('stripe')
@Public()
export class StripeConnectWebhookController {
  constructor(private readonly payoutsService: PayoutsService) {}

  @Post('connect-webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Stripe Connect webhook',
    description:
      'Receives account.updated events from Stripe Connect. ' +
      'Register this URL in your Stripe Connect webhook settings. Do NOT call manually.',
  })
  @ApiResponse({ status: 200, description: 'Event received' })
  @ApiResponse({ status: 400, description: 'Invalid signature' })
  async handleConnectWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    const payload = req.rawBody;
    if (!payload) {
      return { received: false };
    }
    return this.payoutsService.handleConnectWebhook(payload, signature);
  }
}
