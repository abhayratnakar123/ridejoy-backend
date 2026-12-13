import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PaymentPlansService } from './payment-plans.service';
import { BookingsService } from './bookings.service';

/**
 * The daily payment-plan run, mid-morning US Eastern (15:00 UTC) so texts
 * about a charge never arrive in the middle of the night.
 */
@Injectable()
export class PaymentPlansCron {
  private readonly logger = new Logger(PaymentPlansCron.name);

  constructor(
    private readonly plans: PaymentPlansService,
    private readonly bookings: BookingsService,
  ) {}

  @Cron('0 15 * * *')
  async run(): Promise<void> {
    try {
      await this.plans.reconcileDeposits();
      await this.plans.cancelPaymentsOfEndedBookings();
      const { charged, declined } = await this.plans.chargeDuePayments();
      const reminded = await this.plans.sendReminders();
      const lapsed = await this.cancelLapsed();
      this.logger.log(
        `Payment plans: ${charged} charged, ${declined} declined, ${reminded} reminders, ${lapsed} cancelled for non-payment`,
      );
    } catch (e) {
      this.logger.error('Payment plan run failed', e);
    }
  }

  /**
   * A plan still unpaid a week past its balance due date is cancelled as the
   * traveler backing out, under the listing's cancellation policy — so the
   * host keeps their non-refundable deposit, exactly as the traveler agreed
   * at checkout.
   */
  async cancelLapsed(): Promise<number> {
    const lapsed = await this.plans.lapsedBookings();
    let n = 0;
    for (const booking of lapsed) {
      try {
        await this.bookings.cancelBooking(
          booking.travelerId,
          booking.id,
          'Payment plan balance not paid by the due date',
        );
        n++;
      } catch (e) {
        this.logger.error(
          `Could not cancel lapsed plan booking ${booking.id}`,
          e,
        );
      }
    }
    return n;
  }
}
