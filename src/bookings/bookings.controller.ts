import {
  Controller,
  Get,
  Post,
  Delete,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { BookingsService, HOST_BOOKINGS_VIEWS, type HostBookingsView } from './bookings.service';
import { PaymentPlansService } from './payment-plans.service';
import { BookingCheckoutService } from './booking-checkout.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { CreateBookingCheckoutDto } from './dto/create-booking-checkout.dto';
import { BookingGroupResponseDto } from './dto/booking-group-response.dto';
import { CancelBookingDto } from './dto/cancel-booking.dto';
import { SetBookingHorsesDto } from './dto/set-booking-horses.dto';
import { PaymentSheetCustomerDto } from './dto/payment-sheet-customer.dto';
import { CancellationPreviewDto } from './dto/cancellation-preview.dto';
import { BookingResponseDto } from './dto/booking-response.dto';
import { HostStatsResponseDto } from './dto/host-stats-response.dto';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

// ─── TRAVELER BOOKING CONTROLLER ────────────────────────────────────────────

@ApiTags('Traveler — Bookings')
@Controller('traveler/bookings')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly checkoutService: BookingCheckoutService,
    private readonly paymentPlans: PaymentPlansService,
  ) {}

  // ─── CART CHECKOUT ── declared before `:id` routes ────────────────────────

  @Post('checkout')
  @ApiOperation({
    summary: 'Check out a cart of listings from one host',
    description:
      'Books 2–10 listings from the SAME host with ONE Stripe PaymentIntent. Each item has its own dates, guests, horses, bookingType and price_breakdown. ' +
      'The response carries a single `stripeClientSecret` for the whole cart. After payment, all listings are confirmed together — ' +
      'if any listing was taken while paying, the whole payment is refunded. Instant and request listings can be mixed; ' +
      'pay-later is only offered when every listing is instant.',
  })
  @ApiResponse({ status: 201, description: 'Cart checkout initiated', type: BookingGroupResponseDto })
  @ApiResponse({ status: 400, description: 'Different hosts, duplicate listing, dates unavailable, or invalid input' })
  @ApiResponse({ status: 404, description: 'A property is not found or not published' })
  async checkout(
    @CurrentUser('id') travelerId: string,
    @Body() dto: CreateBookingCheckoutDto,
  ): Promise<{ success: boolean; data: BookingGroupResponseDto }> {
    const group = await this.checkoutService.checkout(travelerId, dto);
    return { success: true, data: group };
  }

  @Post('payment-sheet')
  @ApiOperation({
    summary: 'Saved cards for the Payment Sheet',
    description:
      "Call right before showing the Payment Sheet for one of the traveler's unpaid PaymentIntents " +
      '(booking or cart). Returns `customerId` + `customerSessionClientSecret` for `initPaymentSheet`, ' +
      'so the Sheet shows saved cards and offers to save a new one. Card details stay at Stripe.',
  })
  @ApiResponse({ status: 201, description: 'Customer session created' })
  @ApiResponse({ status: 404, description: 'Payment not found for this traveler' })
  async paymentSheet(
    @CurrentUser('id') travelerId: string,
    @Body() dto: PaymentSheetCustomerDto,
  ): Promise<{ customerId: string; customerSessionClientSecret: string }> {
    // Returned bare: the global ResponseInterceptor adds the { success, data }
    // envelope. Wrapping here too nested the fields one level deeper than the
    // app reads, so the Payment Sheet never got the customer and never offered
    // to save a card.
    return this.bookingsService.paymentSheetCustomer(
      travelerId,
      dto.paymentIntentId,
    );
  }

  @Get('payment-plan-preview')
  @ApiOperation({
    summary: 'Preview the payment plan for a trip',
    description:
      'Returns the schedule a traveler would agree to with `paymentOption: "plan"` — first charge (host deposit + service fee), ' +
      'then monthly payments ending on the balance due date — or `null` when this listing offers no plan for these dates. ' +
      'Amounts in cents; pass the same totals as the booking price breakdown.',
  })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'checkInDate', required: true, example: '2027-07-20' })
  @ApiQuery({ name: 'totalCents', required: true, example: 543500 })
  @ApiQuery({ name: 'serviceFeesCents', required: false, example: 25881 })
  async paymentPlanPreview(
    @Query('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('checkInDate') checkInDate: string,
    @Query('totalCents') totalCents: string,
    @Query('serviceFeesCents') serviceFeesCents?: string,
  ) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(checkInDate ?? '')) {
      throw new BadRequestException('checkInDate must be YYYY-MM-DD');
    }
    const total = Math.round(Number(totalCents));
    if (!Number.isFinite(total) || total <= 0) {
      throw new BadRequestException('totalCents must be a positive number');
    }
    const data = await this.paymentPlans.preview(
      propertyId,
      checkInDate.slice(0, 10),
      total,
      Math.max(0, Math.round(Number(serviceFeesCents) || 0)),
    );
    return { success: true, data };
  }

  @Get(':id/payment-plan')
  @ApiOperation({
    summary: "A payment-plan booking's payments",
    description:
      'Every payment (0 = deposit) with its date, amount and status, what is paid and what is left, and ' +
      '`actionNeededInstallmentId` when a payment was declined or is overdue. `null` for a booking paid in full.',
  })
  async paymentPlan(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) bookingId: string,
  ) {
    const data = await this.paymentPlans.viewForTraveler(travelerId, bookingId);
    return { success: true, data };
  }

  @Post(':id/payment-plan/:installmentId/pay')
  @ApiOperation({
    summary: 'Pay one payment-plan payment now',
    description:
      'For a declined or upcoming payment. Returns a PaymentIntent for the Payment Sheet; the card used is saved and ' +
      'charged for the remaining payments.',
  })
  async payInstallment(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) bookingId: string,
    @Param('installmentId', ParseUUIDPipe) installmentId: string,
  ) {
    const data = await this.paymentPlans.payNow(
      travelerId,
      bookingId,
      installmentId,
    );
    return { success: true, data };
  }

  @Get('checkout/:groupId')
  @ApiOperation({ summary: 'Get a cart checkout and its bookings' })
  @ApiParam({ name: 'groupId', description: 'Cart checkout (booking group) UUID' })
  @ApiResponse({ status: 200, description: 'Cart checkout', type: BookingGroupResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async getCheckout(
    @CurrentUser('id') travelerId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
  ): Promise<{ success: boolean; data: BookingGroupResponseDto }> {
    const group = await this.checkoutService.getGroup(travelerId, groupId);
    return { success: true, data: group };
  }

  @Delete('checkout/:groupId/hold')
  @ApiOperation({
    summary: 'Release a cart checkout hold (left checkout)',
    description:
      'Call when the traveler backs out of the payment sheet for a cart. Voids the shared PaymentIntent and frees every listing in the cart. ' +
      'No-op if the cart already paid or is no longer pending.',
  })
  @ApiParam({ name: 'groupId', description: 'Cart checkout (booking group) UUID' })
  @ApiResponse({ status: 200, description: 'Hold released (or already resolved)' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async releaseCheckoutHold(
    @CurrentUser('id') travelerId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
  ): Promise<{ success: boolean; data: { released: boolean } }> {
    const result = await this.checkoutService.releaseGroupHold(travelerId, groupId);
    return { success: true, data: result };
  }

  @Post()
  @ApiOperation({
    summary: 'Initiate a booking',
    description:
      'Creates a booking and a Stripe PaymentIntent. ' +
      'The response contains `stripeClientSecret` — use this with Stripe.js on the frontend to confirm payment. ' +
      'Set `bookingType: "instant"` to confirm immediately, or `"request"` to wait for host approval.',
  })
  @ApiResponse({ status: 201, description: 'Booking initiated', type: BookingResponseDto })
  @ApiResponse({ status: 400, description: 'Dates unavailable / invalid input' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async initiateBooking(
    @CurrentUser('id') travelerId: string,
    @Body() dto: CreateBookingDto,
  ): Promise<{ success: boolean; data: BookingResponseDto }> {
    const booking = await this.bookingsService.initiateBooking(travelerId, dto);
    return { success: true, data: booking };
  }

  @Get('promo-code')
  @ApiOperation({
    summary: 'Check a promo code before checkout',
    description:
      'Today every valid code waives the traveler service fee on one booking. ' +
      'Send the same code as `discountCode` with the booking and set the price_breakdown service_fee to 0.',
  })
  @ApiQuery({ name: 'code', required: true, example: 'THANKYOU' })
  async checkPromoCode(
    @CurrentUser('id') travelerId: string,
    @Query('code') code: string,
  ) {
    const result = await this.bookingsService.checkPromoCode(travelerId, code);
    if (!result) {
      return { valid: false, message: 'Enter a code.' };
    }
    if ('error' in result) return { valid: false, message: result.error };
    return {
      valid: true,
      code: result.code,
      waivesTravelerServiceFee: true,
      message: 'No service fee on this booking!',
    };
  }

  @Get('price-quote')
  @ApiOperation({
    summary: 'Get a price quote without creating a booking',
    description:
      'Returns breakdown: nights, base amount, service fee (10%), total — all in cents and formatted. ' +
      'On a day-experience listing pass the same date for `checkIn` and `checkOut`: the reply comes back with `isDayUse: true`, `nights: 0` and `days: 1`. Every other listing still rejects a same-day range. ' +
      'A listing that has opted into multi-day experiences also accepts a real date range there: same response shape, but `days` is the number of consecutive days requested (e.g. 3) and `checkOut` is not forced to the next day. Every other day-experience listing still rejects a range. ' +
      'Day experiences are often priced per person, so pass `guests` (and `adults` / `children` for tiered pricing) or the quote assumes a party of one.',
  })
  @ApiQuery({ name: 'propertyId', required: true })
  @ApiQuery({ name: 'checkIn', required: true, example: '2026-07-01' })
  @ApiQuery({ name: 'checkOut', required: true, example: '2026-07-05' })
  @ApiQuery({ name: 'guests', required: false, example: 2 })
  @ApiQuery({ name: 'adults', required: false, example: 2 })
  @ApiQuery({ name: 'children', required: false, example: 1 })
  @ApiResponse({ status: 200, description: 'Price quote' })
  async getPriceQuote(
    @Query('propertyId') propertyId: string,
    @Query('checkIn') checkIn: string,
    @Query('checkOut') checkOut: string,
    @Query('guests') guests?: string,
    @Query('adults') adults?: string,
    @Query('children') children?: string,
  ) {
    const count = (raw: string | undefined) => {
      const n = Number.parseInt(raw ?? '', 10);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };
    return this.bookingsService.getPriceQuote(propertyId, checkIn, checkOut, {
      guests: count(guests),
      adults: count(adults),
      children: count(children),
    });
  }

  @Get()
  @ApiOperation({ summary: "Get traveler's booking history" })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, description: 'Paginated booking list' })
  async getMyBookings(
    @CurrentUser('id') travelerId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.bookingsService.getMyBookings(
      travelerId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single booking by ID' })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, description: 'Booking detail', type: BookingResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async getBookingById(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<BookingResponseDto> {
    return this.bookingsService.getBookingById(travelerId, id);
  }

  @Put(':id/horses')
  @ApiOperation({
    summary: 'Set which saved horses are coming (after paying)',
    description:
      'Pay first, details later: replaces the booking\'s horse list with the rider\'s own saved horses, up to the number they paid for.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  async setBookingHorses(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetBookingHorsesDto,
  ): Promise<{ success: boolean; data: BookingResponseDto }> {
    const data = await this.bookingsService.setBookingHorses(
      travelerId,
      id,
      dto.savedHorseIds,
    );
    return { success: true, data };
  }

  @Delete(':id/hold')
  @ApiOperation({
    summary: 'Release a pending hold (left checkout)',
    description:
      'Call when the traveler backs out of the Stripe checkout sheet. Immediately frees the held dates ' +
      'and voids the uncaptured PaymentIntent, instead of waiting for the hold to expire. ' +
      'No-op if the booking already paid or is no longer pending.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, description: 'Hold released (or already resolved)' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async releaseHold(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean; data: { released: boolean } }> {
    const result = await this.bookingsService.releaseHold(travelerId, id);
    return { success: true, data: result };
  }

  @Get(':id/cancellation-preview')
  @ApiOperation({
    summary: 'What cancelling this booking would refund',
    description:
      'Read-only — nothing is cancelled and no money moves. Itemises the refund into what comes back to the traveler, what the host keeps as their non-refundable deposit, and what RideJoy keeps as the service fee, plus a ready-to-display `summary` sentence. ' +
      'Computed by the same code the cancel itself runs, so the two cannot disagree. Show it in the confirm dialog: a traveler who only discovers the penalty afterwards raises a dispute.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, type: CancellationPreviewDto })
  @ApiResponse({ status: 400, description: 'Cannot cancel in current status' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async previewCancellation(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean; data: CancellationPreviewDto }> {
    const preview = await this.bookingsService.previewCancellation(
      travelerId,
      id,
    );
    return { success: true, data: preview };
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary: 'Cancel a booking',
    description:
      'Cancels the booking and triggers a Stripe refund/cancellation automatically. ' +
      'When the traveler is the one cancelling, RideJoy keeps its service fee, and a host who had already confirmed keeps their non-refundable deposit — call `GET :id/cancellation-preview` first to show those amounts. A host cancelling, declining, or missing their response deadline always refunds in full.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, description: 'Booking cancelled', type: BookingResponseDto })
  @ApiResponse({ status: 400, description: 'Cannot cancel in current status' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async cancelBooking(
    @CurrentUser('id') travelerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ): Promise<{ success: boolean; data: BookingResponseDto }> {
    const booking = await this.bookingsService.cancelBooking(travelerId, id, dto.reason);
    return { success: true, data: booking };
  }
}

// ─── HOST BOOKING CONTROLLER ─────────────────────────────────────────────────

@ApiTags('Host — Booking Management')
@Controller('host/bookings')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostBookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  @ApiOperation({
    summary: "Get all bookings for host's properties",
    description:
      "Returns the caller's own bookings plus the bookings of any host they are an accepted co-host of.",
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, description: 'Paginated host booking list' })
  @ApiQuery({
    name: 'view',
    required: false,
    enum: HOST_BOOKINGS_VIEWS,
    description: 'Only one tab: requests, upcoming, current (staying now), past or cancelled. Omit for everything, newest first.',
  })
  async getHostBookings(
    @CurrentUser('id') userId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('view') view?: string,
  ) {
    if (view && !(HOST_BOOKINGS_VIEWS as readonly string[]).includes(view)) {
      throw new BadRequestException(`view must be one of ${HOST_BOOKINGS_VIEWS.join(', ')}`);
    }
    return this.bookingsService.getHostBookings(
      userId,
      page ? parseInt(page, 10) : 1,
      limit ? Math.min(parseInt(limit, 10), 100) : 20,
      view as HostBookingsView | undefined,
    );
  }

  @Get('views')
  @ApiOperation({ summary: 'How many bookings are in each tab (requests, upcoming, current, past, cancelled)' })
  async getHostBookingViewCounts(@CurrentUser('id') userId: string) {
    return this.bookingsService.getHostBookingViewCounts(userId);
  }

  @Get('stats')
  @ApiOperation({
    summary: 'Get aggregated booking stats for the host',
    description:
      'Returns total earnings (completed bookings), booked count (confirmed + completed), ' +
      'cancelled count, and pending count — both overall and broken down per property.',
  })
  @ApiResponse({ status: 200, description: 'Host booking statistics', type: HostStatsResponseDto })
  async getHostStats(
    @CurrentUser('id') hostId: string,
  ): Promise<{ success: boolean; data: HostStatsResponseDto }> {
    const stats = await this.bookingsService.getHostStats(hostId);
    return { success: true, data: stats };
  }

  @Get('guest-status')
  @ApiOperation({
    summary: 'Get guests grouped by stay status',
    description:
      'Returns three lists for the host: **arriving** (checking in today), ' +
      '**in_stay** (currently on-property), and **checked_out** (departed / completed).',
  })
  @ApiResponse({ status: 200, description: 'Guest status groups' })
  async getGuestStatus(
    @CurrentUser('id') hostId: string,
  ): Promise<{
    success: boolean;
    data: {
      arriving: BookingResponseDto[];
      in_stay: BookingResponseDto[];
      checked_out: BookingResponseDto[];
    };
  }> {
    const data = await this.bookingsService.getHostGuestStatus(hostId);
    return { success: true, data };
  }

  @Get('property/:propertyId')
  @ApiOperation({ summary: 'Get bookings for a specific property' })
  @ApiParam({ name: 'propertyId', description: 'Property UUID' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiResponse({ status: 200, description: 'Property bookings' })
  async getPropertyBookings(
    @CurrentUser('id') hostId: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.bookingsService.getPropertyBookings(
      hostId,
      propertyId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get(':id')
  @ApiOperation({
    summary: 'One booking, as its host sees it',
    description: 'The rider, horses and stay, plus hostEarnings (subtotal, host fee and payout). Host or active co-host only.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  async getHostBooking(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookingsService.getHostBookingById(userId, id);
  }

  @Post(':id/approve')
  @ApiOperation({
    summary: 'Approve a request-to-book booking',
    description: 'Only works for bookings with bookingType="request" and status="awaiting_host". Confirms the booking and blocks the dates.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, description: 'Booking approved', type: BookingResponseDto })
  @ApiResponse({ status: 400, description: 'Cannot approve' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  async approveBooking(
    @CurrentUser('id') hostId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ success: boolean; data: BookingResponseDto }> {
    const booking = await this.bookingsService.hostApprove(hostId, id);
    return { success: true, data: booking };
  }

  @Post(':id/decline')
  @ApiOperation({
    summary: 'Decline a request-to-book booking',
    description: 'Cancels the booking and issues a full refund via Stripe.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, description: 'Booking declined', type: BookingResponseDto })
  @ApiResponse({ status: 400, description: 'Cannot decline' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  async declineBooking(
    @CurrentUser('id') hostId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ): Promise<{ success: boolean; data: BookingResponseDto }> {
    const booking = await this.bookingsService.hostDecline(hostId, id, dto.reason);
    return { success: true, data: booking };
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary: 'Cancel a booking as the host',
    description:
      'Lets the host cancel one of their bookings (e.g. a confirmed stay). ' +
      'Unlike a traveler cancellation, this ALWAYS issues a full refund to the traveler, ' +
      'releases the blocked calendar dates, and emails both parties.',
  })
  @ApiParam({ name: 'id', description: 'Booking UUID' })
  @ApiResponse({ status: 200, description: 'Booking cancelled with full refund', type: BookingResponseDto })
  @ApiResponse({ status: 400, description: 'Cannot cancel in current status' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  async hostCancelBooking(
    @CurrentUser('id') hostId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ): Promise<{ success: boolean; data: BookingResponseDto }> {
    const booking = await this.bookingsService.hostCancel(hostId, id, dto.reason);
    return { success: true, data: booking };
  }
}
