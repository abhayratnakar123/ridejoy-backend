import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Repository } from 'typeorm';
import {
  Booking,
  BookingStatus,
  BookingType,
  CancelledBy,
  PaymentStatus,
  HostApprovalStatus,
} from './entities/booking.entity';
import { StripeService } from '../services/stripe/stripe.service';
import { BookingsService, REDIRECT_GRACE_MS } from './bookings.service';
import { BadgesService } from '../badges/badges.service';
import { DEFAULT_HOST_RESPONSE_WINDOW_MS } from './host-response-window';

@Injectable()
export class BookingsCronService {
  private readonly logger = new Logger(BookingsCronService.name);

  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    private readonly stripeService: StripeService,
    private readonly bookingsService: BookingsService,
    private readonly badges: BadgesService,
  ) {}

  // ─── ABANDONED INSTANT BOOKINGS (payment never completed) ────────────────

  @Cron('*/15 * * * *')
  async releaseAbandonedBookings() {
    const now = new Date();
    const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000);

    // A pending booking is abandoned once its soft-hold has expired
    // (`holdExpiresAt < now`). Legacy rows created before holds existed have a
    // null `holdExpiresAt` — fall back to the original 15-minute age cutoff for
    // those. The hold expiry already frees the dates in the availability check;
    // this cron just does the Stripe void + status cleanup.
    const abandonedBookings = await this.bookingRepo
      .createQueryBuilder('booking')
      .where('booking.status = :pending', { pending: BookingStatus.pending })
      .andWhere(
        '(booking.holdExpiresAt < :now OR (booking.holdExpiresAt IS NULL AND booking.createdAt < :fifteenMinutesAgo))',
        { now, fifteenMinutesAgo },
      )
      // Cart bookings share one PaymentIntent — voiding it per booking would
      // run the cleanup N times. BookingCheckoutService.releaseAbandonedGroups
      // handles them as a unit.
      .andWhere('booking.bookingGroupId IS NULL')
      .getMany();

    if (abandonedBookings.length === 0) return;

    this.logger.log(
      `Releasing ${abandonedBookings.length} abandoned pending booking(s)...`,
    );

    for (const booking of abandonedBookings) {
      try {
        // No PaymentIntent ever attached — nothing was charged, just expire it.
        if (!booking.stripePaymentIntentId) {
          await this.expireBooking(booking.id);
          continue;
        }

        // Check the real payment state on Stripe BEFORE doing anything. A
        // traveler can pay right at the 15-minute boundary; we must never
        // cancel a booking the customer actually paid for.
        let pi: { status: string };
        try {
          pi = await this.stripeService.retrievePaymentIntent(
            booking.stripePaymentIntentId,
          );
        } catch (err: any) {
          // Couldn't reach Stripe — don't guess. Leave it pending; the next
          // run (or the webhook) will resolve it.
          this.logger.warn(
            `Could not retrieve PI for booking ${booking.id}: ${err.message} — skipping this round`,
          );
          continue;
        }

        switch (pi.status) {
          case 'succeeded':
            // Paid at the boundary. NEVER cancel — confirm it so the charge
            // isn't stranded. confirmBooking is idempotent and routes request
            // bookings to awaiting_host vs instant to confirmed.
            this.logger.warn(
              `Abandoned booking ${booking.id} was actually paid — confirming instead of cancelling`,
            );
            await this.bookingsService.confirmBooking(booking.id);
            break;

          case 'processing':
            // Payment is in flight — leave it; the webhook or a later run
            // resolves it once Stripe finalizes.
            this.logger.log(
              `Booking ${booking.id} payment still processing — skipping this round`,
            );
            break;

          case 'canceled':
            // Already voided on Stripe's side — just reflect it locally.
            await this.expireBooking(booking.id);
            break;

          case 'requires_action': {
            // The traveler is off-site finishing something: a BNPL application
            // (Affirm/Klarna/Cash App Afterpay) or a 3DS challenge. An Affirm
            // application routinely runs past the 10-minute hold, so voiding
            // here would cancel the payment mid-application. Give it a grace
            // period and only void once it's clearly stale.
            const holdRef = booking.holdExpiresAt ?? booking.createdAt;
            if (now.getTime() - holdRef.getTime() < REDIRECT_GRACE_MS) {
              this.logger.log(
                `Booking ${booking.id} awaiting off-site payment action — within grace, skipping this round`,
              );
              break;
            }
            this.logger.warn(
              `Booking ${booking.id} stuck in requires_action past grace — voiding`,
            );
            await this.voidAndExpire(booking.id, booking.stripePaymentIntentId);
            break;
          }

          default:
            // requires_payment_method / requires_confirmation — the traveler
            // never got as far as an off-site flow, so it's safe to void.
            await this.voidAndExpire(booking.id, booking.stripePaymentIntentId);
        }
      } catch (err: any) {
        this.logger.error(
          `Failed to release abandoned booking ${booking.id}: ${err.message}`,
        );
      }
    }
  }

  /**
   * Voids the uncaptured PaymentIntent (best-effort — a Stripe failure must not
   * strand the booking as `pending` forever) and expires the booking.
   */
  private async voidAndExpire(
    bookingId: string,
    paymentIntentId: string,
  ): Promise<void> {
    try {
      await this.stripeService.cancelPaymentIntent(paymentIntentId);
    } catch (stripeErr: any) {
      this.logger.warn(
        `Could not cancel Stripe PI for booking ${bookingId}: ${stripeErr.message}`,
      );
    }
    await this.expireBooking(bookingId);
  }

  /** Marks an unpaid, abandoned booking as expired/cancelled. */
  private async expireBooking(bookingId: string): Promise<void> {
    await this.bookingRepo.update(bookingId, {
      status: BookingStatus.cancelled,
      cancelledAt: new Date(),
      cancelledBy: CancelledBy.system,
      cancelReason: 'Payment not completed — booking expired',
      paymentStatus: PaymentStatus.failed,
    });
    // No settlement call: nothing was ever captured, so there is nothing to
    // divide. `paymentStatus: failed` would make applySettlement a no-op anyway.
    this.logger.log(`Abandoned booking ${bookingId} cancelled`);
  }

  // ─── REQUEST BOOKINGS: AUTO-CANCEL IF HOST DOESN'T RESPOND IN TIME ───────
  //
  // The window is per booking — 24h, 7, 14 or 25 days depending on how far
  // ahead of check-in it was booked — and stored as `hostResponseDeadline`
  // when payment succeeds (see host-response-window.ts).

  @Cron('0 * * * *') // runs every hour
  async autoExpireUnapprovedRequests() {
    const now = new Date();
    const unanswered = {
      status: BookingStatus.awaiting_host,
      bookingType: BookingType.request,
      paymentStatus: PaymentStatus.succeeded,
      hostApprovalStatus: HostApprovalStatus.pending,
    };

    const expiredRequests = await this.bookingRepo.find({
      where: [
        { ...unanswered, hostResponseDeadline: LessThan(now) },
        // Safety net for a row with no deadline: the original flat 24h rule.
        {
          ...unanswered,
          hostResponseDeadline: IsNull(),
          createdAt: LessThan(
            new Date(now.getTime() - DEFAULT_HOST_RESPONSE_WINDOW_MS),
          ),
        },
      ],
    });

    if (expiredRequests.length === 0) return;

    this.logger.log(
      `Auto-cancelling ${expiredRequests.length} unapproved request booking(s) past their host response deadline...`,
    );

    for (const booking of expiredRequests) {
      try {
        let stripeFailed = false;

        // Payment was already captured — issue a full refund (of this booking's
        // own total when it is part of a cart sharing one PaymentIntent)
        if (booking.stripePaymentIntentId) {
          try {
            await this.bookingsService.refundBookingPayment(booking);
            this.logger.log(
              `Refund initiated for booking ${booking.id} (PI: ${booking.stripePaymentIntentId})`,
            );
          } catch (stripeErr: any) {
            this.logger.error(
              `Refund failed for booking ${booking.id}: ${stripeErr.message}`,
            );
            stripeFailed = true;
          }
        }

        if (stripeFailed) {
          // The refund didn't go through — the traveler's money is still with
          // the platform. Park the booking as "disputed" for manual review
          // instead of recording a refund that never happened (mirrors the
          // hostCancel / cancelBooking failure handling).
          await this.bookingRepo.update(booking.id, {
            status: BookingStatus.disputed,
            paymentStatus: PaymentStatus.succeeded,
            refundAmountCents: 0,
            hostApprovalStatus: HostApprovalStatus.declined,
            cancelReason:
              'Host did not respond in time — auto-refund failed, needs manual review',
          });
          this.logger.warn(
            `Request booking ${booking.id} flagged disputed — auto-cancel refund failed`,
          );
          continue;
        }

        await this.bookingRepo.update(booking.id, {
          status: BookingStatus.cancelled,
          cancelledAt: new Date(),
          // Not the traveler's doing, so nothing is withheld — the host simply
          // never answered.
          cancelledBy: CancelledBy.system,
          cancelReason:
            'Host did not respond in time — automatically cancelled',
          paymentStatus: PaymentStatus.refunded,
          refundAmountCents: booking.totalCents,
          hostApprovalStatus: HostApprovalStatus.declined,
        });
        await this.bookingsService.applySettlement(
          this.bookingRepo.manager,
          booking.id,
        );

        this.logger.log(
          `Request booking ${booking.id} auto-cancelled (host timeout)`,
        );
      } catch (err: any) {
        this.logger.error(
          `Failed to auto-cancel request booking ${booking.id}: ${err.message}`,
        );
      }
    }
  }

  // ─── COMPLETE FINISHED STAYS (checkout date has passed) ──────────────────

  /**
   * Transitions confirmed bookings to `completed` once their check-out date is
   * fully in the past. Host earnings and payout balance only count completed
   * bookings, so without this they'd stay at $0 forever. Uses a strict
   * `checkOutDate < today` so a stay is only completed after the entire
   * checkout day has passed (no risk of completing while the guest is still on-site).
   */
  @Cron('0 3 * * *') // runs daily at 03:00 — check-out is date-granular, so daily is enough
  async completeFinishedBookings() {
    const todayStr = new Date().toISOString().split('T')[0];

    // Capture who is affected before the bulk update so we can re-evaluate
    // stay-based badges right after completion: travelers (unique states,
    // weekend stays) and hosts (unique guest states — Porch Light On ladder).
    const due = await this.bookingRepo.find({
      where: {
        status: BookingStatus.confirmed,
        checkOutDate: LessThan(todayStr),
      },
      select: { id: true, travelerId: true, hostId: true },
    });

    const result = await this.bookingRepo.update(
      {
        status: BookingStatus.confirmed,
        checkOutDate: LessThan(todayStr),
      },
      { status: BookingStatus.completed },
    );

    if (result.affected) {
      this.logger.log(
        `Marked ${result.affected} confirmed booking(s) as completed (checkout passed)`,
      );
    }

    const affectedUserIds = [
      ...new Set(
        due
          .flatMap((b) => [b.travelerId, b.hostId])
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    for (const userId of affectedUserIds) {
      // Non-fatal: badge evaluation must never break the completion cron.
      await this.badges.evaluateForUser(userId).catch((err) => {
        this.logger.warn(
          `Badge evaluation failed for user ${userId}: ${(err as Error).message}`,
        );
      });
    }
  }
}
