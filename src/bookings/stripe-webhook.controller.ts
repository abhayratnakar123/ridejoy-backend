import {
  Controller,
  Post,
  Req,
  Headers,
  BadRequestException,
  Logger,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { PaymentPlansService } from './payment-plans.service';
import { BookingsService } from './bookings.service';
import { BookingCheckoutService } from './booking-checkout.service';
import { StripeService } from '../services/stripe/stripe.service';
import { Public } from '../common/decorators/public.decorator';

@ApiTags('Stripe Webhooks')
@Controller('stripe')
@Public()
@SkipThrottle() // Stripe retries from a few IPs; dropping events loses payments
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);

  constructor(
    private readonly bookingsService: BookingsService,
    private readonly checkoutService: BookingCheckoutService,
    private readonly stripeService: StripeService,
    private readonly configService: ConfigService,
    private readonly paymentPlans: PaymentPlansService,
  ) {}

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Stripe webhook endpoint',
    description:
      'Receives Stripe events. Must be registered in the Stripe dashboard. ' +
      'Requires raw body (configured in main.ts). Do NOT call this manually.',
  })
  @ApiResponse({ status: 200, description: 'Event received' })
  @ApiResponse({ status: 400, description: 'Invalid signature' })
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string,
  ) {
    const webhookSecret = this.configService.get<string>('STRIPE_WEBHOOK_SECRET') ?? '';

    if (!webhookSecret) {
      this.logger.warn('STRIPE_WEBHOOK_SECRET not configured — skipping signature verification');
    }

    // rawBody is set by NestFactory.create({ rawBody: true }) in main.ts
    const payload = req.rawBody;
    if (!payload) {
      throw new BadRequestException('Missing raw body');
    }

    let event: any;
    if (webhookSecret) {
      try {
        event = this.stripeService.constructWebhookEvent(payload, signature, webhookSecret);
      } catch (err: any) {
        this.logger.error(`Webhook signature verification failed: ${err.message}`);
        throw new BadRequestException(`Webhook Error: ${err.message}`);
      }
    } else {
      // Dev mode — parse without verification
      event = JSON.parse(payload.toString());
    }

    const { type, data } = event;
    this.logger.log(`Stripe webhook: ${type}`);

    // Payment-plan installments (every payment after the deposit) carry
    // `installmentId`, never `bookingId` — a declined one must not be read as
    // the booking's checkout payment failing.
    const installmentId: string | undefined = type.startsWith('payment_intent.')
      ? data.object?.metadata?.installmentId
      : undefined;
    if (installmentId) {
      if (type === 'payment_intent.succeeded') {
        await this.paymentPlans.onInstallmentSucceeded(installmentId, data.object.id);
      } else {
        this.logger.log(`Installment ${installmentId}: ${type}`);
      }
      return { received: true };
    }

    // Cart checkouts: one PaymentIntent covers several bookings and carries
    // `bookingGroupId` instead of `bookingId`. Route those first; everything
    // else falls through to the single-booking handling below, unchanged.
    const groupId: string | undefined = type.startsWith('payment_intent.')
      ? data.object?.metadata?.bookingGroupId
      : undefined;
    if (groupId) {
      switch (type) {
        case 'payment_intent.succeeded': {
          const paymentIntent = data.object;
          const method =
            this.methodFromPayload(paymentIntent) ??
            (await this.stripeService.resolvePaymentMethodType(paymentIntent.id));
          await this.checkoutService.confirmGroup(groupId, method);
          break;
        }
        case 'payment_intent.processing':
          await this.checkoutService.markGroupProcessing(
            groupId,
            this.methodFromPayload(data.object),
          );
          break;
        case 'payment_intent.canceled':
          await this.checkoutService.cancelGroupForCanceledPayment(groupId);
          break;
        case 'payment_intent.payment_failed':
          // The traveler can retry another card on the same PaymentIntent;
          // an abandoned cart is expired by its hold and the cleanup cron.
          this.logger.warn(`Cart ${groupId} payment attempt failed — hold kept for retry`);
          break;
        default:
          this.logger.debug(`Unhandled Stripe event type for cart: ${type}`);
      }
      return { received: true };
    }

    switch (type) {
      case 'payment_intent.succeeded': {
        const paymentIntent = data.object;
        const bookingId = paymentIntent.metadata?.bookingId;
        if (bookingId) {
          const method =
            this.methodFromPayload(paymentIntent) ??
            (await this.stripeService.resolvePaymentMethodType(paymentIntent.id));
          await this.bookingsService.confirmBooking(bookingId, method);
          if (paymentIntent.metadata?.paymentPlan === '1') {
            await this.paymentPlans.markDepositPaid(bookingId);
          }
        } else {
          this.logger.warn(`payment_intent.succeeded — no bookingId in metadata`);
        }
        break;
      }

      // BNPL (Affirm / Klarna / Cash App Afterpay) settles asynchronously: the
      // traveler finishes the lender's flow, Stripe reports `processing`, and
      // `succeeded` can arrive minutes later. Without this the booking looks
      // unpaid in that gap and its 10-minute hold has long since lapsed.
      case 'payment_intent.processing': {
        const paymentIntent = data.object;
        const bookingId = paymentIntent.metadata?.bookingId;
        if (bookingId) {
          await this.bookingsService.markPaymentProcessing(
            bookingId,
            this.methodFromPayload(paymentIntent),
          );
        } else {
          this.logger.warn(`payment_intent.processing — no bookingId in metadata`);
        }
        break;
      }

      case 'payment_intent.payment_failed': {
        const paymentIntent = data.object;
        const bookingId = paymentIntent.metadata?.bookingId;
        if (bookingId) {
          await this.bookingsService.handlePaymentFailed(bookingId);
        }
        break;
      }

      case 'payment_intent.canceled': {
        const paymentIntent = data.object;
        const bookingId = paymentIntent.metadata?.bookingId;
        if (bookingId) {
          await this.bookingsService.handlePaymentFailed(bookingId);
        }
        break;
      }

      // A refund that was accepted (pending) later failed — money is back with
      // the platform but the booking still reads as refunded. Flag for review.
      case 'charge.refund.updated':
      case 'refund.updated':
      case 'refund.failed': {
        const refund = data.object;
        if (refund.status === 'failed' || refund.status === 'canceled') {
          const paymentIntentId =
            typeof refund.payment_intent === 'string'
              ? refund.payment_intent
              : refund.payment_intent?.id;
          const refundGroupId: string | undefined = refund.metadata?.bookingGroupId;
          if (refundGroupId) {
            // A whole-cart refund (lost race / late payment on a cancelled cart).
            await this.checkoutService.handleGroupRefundFailed(refundGroupId, refund.status);
          } else if (paymentIntentId) {
            await this.bookingsService.handleRefundFailed(
              paymentIntentId,
              refund.status,
              refund.metadata?.bookingId ?? null,
            );
          } else {
            this.logger.warn(`${type} (${refund.status}) — no payment_intent on refund ${refund.id}`);
          }
        }
        break;
      }

      default:
        this.logger.debug(`Unhandled Stripe event type: ${type}`);
    }

    return { received: true };
  }

  /**
   * Best-effort read of the settling payment method straight off the webhook
   * payload, avoiding an extra Stripe round-trip. `payment_method_types` lists
   * what was *offered*, so it only identifies the method when a single type was
   * available. Returns null when the payload can't say, leaving the caller to
   * decide whether an API call is worth it.
   */
  private methodFromPayload(paymentIntent: any): string | null {
    return (
      paymentIntent?.charges?.data?.[0]?.payment_method_details?.type ??
      paymentIntent?.latest_charge?.payment_method_details?.type ??
      (paymentIntent?.payment_method_types?.length === 1
        ? paymentIntent.payment_method_types[0]
        : null)
    );
  }
}
