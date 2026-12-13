import {
  BadRequestException,
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  Booking,
  BookingStatus,
  CancelledBy,
  PaymentStatus,
} from './entities/booking.entity';
import {
  BookingRefundAdjudication,
  RefundAdjudicationStatus,
} from './entities/booking-refund-adjudication.entity';
import { BookingsService } from './bookings.service';
import { CancellationPoliciesService } from '../modules/cancellation-policies/cancellation-policies.service';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import {
  computeRefundCents,
  daysUntilCheckIn,
  resolveEffectivePolicy,
  type CancellationTier,
} from './cancellation-policy';

/**
 * The single place money moves back to a traveler by an admin's decision.
 *
 * There were two doors into this — the refund queue
 * (`POST /admin/refund-adjudications/:id/decide`) and the ad-hoc refund on a
 * booking (`POST /admin/bookings/:id/refund`) — and they could not see each
 * other. An ad-hoc refund bumped `booking.refund_amount_cents` and left the
 * adjudication `pending`, so the queue went on showing a decided booking as
 * undecided and invited a second refund; and neither took a lock, so two
 * admins acting at once both read the same remaining balance and both called
 * Stripe.
 *
 * Both doors now call `settleRefund`, which is the only thing that touches
 * the booking's refund total, the adjudication row and Stripe. They cannot
 * disagree because there is nothing left to disagree with.
 *
 * It lives in `src/bookings` rather than `src/admin` because it needs
 * `BookingsService` and the booking repositories, which are wired here;
 * `AdminModule` already imports `BookingsModule`, so both admin services get
 * it by injection. It deliberately writes NO audit rows — `AuditLogService`
 * lives under `src/admin`, and injecting it down here would be a cycle. It
 * returns a result and each caller writes its own existing audit action.
 */

/** Where a settlement came from. Only affects the adjudication bookkeeping. */
export type RefundSource = 'adjudication' | 'ad_hoc';

export interface SettleRefundParams {
  bookingId: string;
  /** 0 is legal — "this cancellation is owed nothing" is a real decision. */
  amountCents: number;
  reason: string;
  adminUserId: string;
  source: RefundSource;
  /** Required when `source` is `adjudication`; derived from the booking otherwise. */
  adjudicationId?: string;
  /** Ad-hoc only: also cancel the stay if it is still open. */
  cancelIfOpen?: boolean;
  /**
   * Optimistic concurrency. The refund total the admin's screen was showing;
   * a mismatch means someone refunded in between and the decision was made
   * against stale numbers.
   */
  expectedAlreadyRefundedCents?: number;
}

export interface SettleRefundResult {
  refundedCents: number;
  totalRefundedCents: number;
  paymentStatus: PaymentStatus;
  adjudicationId: string | null;
  adjudicationOutcome: 'settled' | 'top_up_audit_only' | 'none';
  bookingCancelled: boolean;
}

/** Why the refund button is disabled, when it is. */
export type RefundBlockedReason =
  | 'no_payment'
  | 'not_captured'
  | 'fully_refunded'
  | 'settling_elsewhere';

export interface AdminRefundContext {
  booking: {
    id: string;
    status: BookingStatus;
    paymentStatus: PaymentStatus;
    totalCents: number;
    currency: string;
    checkInDate: string | null;
    checkOutDate: string | null;
    /**
     * A day experience booked for one date. `checkOutDate` is the stored
     * `+1 day`, so the console must show the check-in date alone — otherwise an
     * adjudicator reads a two-day stay that was never sold.
     */
    isDayUse: boolean;
    /**
     * Who ended the booking. Decides whether anything was withheld at all —
     * only a traveler backing out withholds money.
     */
    cancelledBy: CancelledBy | null;
    cancelledAt: string | null;
    cancelReason: string | null;
    /** Never leak the PaymentIntent id to the console; this is all it needs. */
    hasPaymentIntent: boolean;
    /** Shares a PaymentIntent with siblings — a refund must always be explicit. */
    isCartBooking: boolean;
    listingTitle: string | null;
    travelerEmail: string | null;
  };
  policy: {
    mode: 'preset' | 'custom';
    preset: string | null;
    policyId: string | null;
    version: number | null;
    tiers: CancellationTier[] | null;
    notes: string | null;
    nonRefundableDepositCents: number;
    /** Which rung won. `snapshot` is the normal case for a real booking. */
    resolvedFrom: 'snapshot' | 'live';
    capturedAt: string | null;
  };
  evaluation: {
    daysUntilCheckIn: number;
    asOf: 'cancellation' | 'cancelled_at' | 'now';
    suggestedRefundCents: number;
    requiresAdjudication: boolean;
    matchedTier: CancellationTier | null;
  };
  money: {
    alreadyRefundedCents: number;
    remainingCents: number;
    /** The suggestion clamped into what is actually left. Prefills the box. */
    prefillCents: number;
    /**
     * Where the money NOT refunded is currently destined, as recorded on the
     * booking. Refunding more moves it out of these — so an admin can see whose
     * money they are about to hand back before they decide, rather than
     * discovering afterwards that a host's payout dropped.
     */
    hostRetainedCents: number;
    platformRetainedCents: number;
  };
  adjudication: null | {
    id: string;
    status: RefundAdjudicationStatus;
    suggestedRefundCents: number;
    decidedRefundCents: number | null;
    decidedAt: string | null;
    decisionNotes: string | null;
    failureReason: string | null;
  };
  refundability: {
    canRefund: boolean;
    reasonCode: RefundBlockedReason | null;
    message: string | null;
    /** True when settling here also clears an open queue item. Say so on screen. */
    willSettleAdjudication: boolean;
  };
}

/** Statuses a refund may still cancel the stay from. */
const OPEN_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.pending,
  BookingStatus.awaiting_host,
  BookingStatus.confirmed,
  BookingStatus.disputed,
];

@Injectable()
export class RefundSettlementService {
  private readonly logger = new Logger(RefundSettlementService.name);

  constructor(
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingRefundAdjudication)
    private readonly adjudications: Repository<BookingRefundAdjudication>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly bookingsService: BookingsService,
    private readonly cancellationPolicies: CancellationPoliciesService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Everything an admin needs to judge a refund on one booking.
   *
   * Pure read. Gives the ad-hoc refund screen the same basis the adjudication
   * screen has, so the two doors cannot diverge in judgement the way they
   * diverged in code.
   */
  async buildRefundContext(bookingId: string): Promise<AdminRefundContext> {
    const booking = await this.bookings.findOne({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException(`Booking ${bookingId} not found`);

    const [adjudication, property, traveler] = await Promise.all([
      this.adjudications.findOne({ where: { bookingId } }),
      booking.propertyId
        ? this.properties.findOne({ where: { id: booking.propertyId } })
        : Promise.resolve(null),
      this.users.findOne({
        where: { id: booking.travelerId },
        select: ['id', 'email'],
      }),
    ]);

    /*
     * The terms the traveler actually paid under. The booking's own snapshot
     * is authoritative; only a booking taken before snapshots existed has to
     * fall back to resolving the listing's live policy.
     */
    const sources =
      booking.cancellationPolicySnapshot || !property
        ? null
        : await this.cancellationPolicies.loadSources(property);
    const policy = resolveEffectivePolicy(
      booking.cancellationPolicySnapshot,
      sources,
    );

    /*
     * Never evaluate as of `now`. A booking cancelled three weeks ago has a
     * check-in date in the past, which floors to a negative number of days and
     * suggests a refund of zero — the opposite of what the policy said when it
     * was actually cancelled. Prefer the number the engine recorded at cancel
     * time, then the cancellation date, and only fall back to now for a
     * booking nobody has cancelled yet.
     */
    let days: number;
    let asOf: AdminRefundContext['evaluation']['asOf'];
    if (adjudication) {
      days = adjudication.daysUntilCheckIn;
      asOf = 'cancellation';
    } else if (booking.cancelledAt && booking.checkInDate) {
      days = daysUntilCheckIn(booking.checkInDate, booking.cancelledAt);
      asOf = 'cancelled_at';
    } else {
      days = booking.checkInDate ? daysUntilCheckIn(booking.checkInDate) : 0;
      asOf = 'now';
    }

    const outcome = computeRefundCents(policy, booking.totalCents, days);

    const alreadyRefundedCents = booking.refundAmountCents ?? 0;
    const remainingCents = Math.max(
      0,
      booking.totalCents - alreadyRefundedCents,
    );
    const prefillCents = Math.min(
      remainingCents,
      Math.max(0, outcome.refundCents),
    );

    const snapshot = booking.cancellationPolicySnapshot ?? {};

    const blocked = this.blockedReason(
      booking,
      remainingCents,
      adjudication?.status ?? null,
    );

    return {
      booking: {
        id: booking.id,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        totalCents: booking.totalCents,
        currency: booking.currency,
        checkInDate: booking.checkInDate,
        checkOutDate: booking.checkOutDate,
        isDayUse: booking.isDayUse ?? false,
        cancelledBy: booking.cancelledBy ?? null,
        cancelledAt: booking.cancelledAt?.toISOString() ?? null,
        cancelReason: booking.cancelReason,
        hasPaymentIntent: Boolean(booking.stripePaymentIntentId),
        isCartBooking: Boolean(booking.bookingGroupId),
        listingTitle: property?.title ?? null,
        travelerEmail: traveler?.email ?? null,
      },
      policy: {
        mode: policy.mode,
        preset: policy.mode === 'preset' ? policy.preset : null,
        policyId: policy.mode === 'custom' ? policy.policyId : null,
        version: policy.mode === 'custom' ? policy.version : null,
        tiers: policy.mode === 'custom' ? policy.tiers : null,
        notes: policy.mode === 'custom' ? policy.notes : null,
        nonRefundableDepositCents: policy.nonRefundableDepositCents,
        resolvedFrom: booking.cancellationPolicySnapshot ? 'snapshot' : 'live',
        capturedAt: (snapshot['capturedAt'] as string) ?? null,
      },
      evaluation: {
        daysUntilCheckIn: days,
        asOf,
        suggestedRefundCents: outcome.refundCents,
        requiresAdjudication: outcome.requiresAdjudication,
        matchedTier: outcome.matchedTier,
      },
      money: {
        alreadyRefundedCents,
        remainingCents,
        prefillCents,
        hostRetainedCents: booking.hostRetainedCents ?? 0,
        platformRetainedCents: booking.platformRetainedCents ?? 0,
      },
      adjudication: adjudication
        ? {
            id: adjudication.id,
            status: adjudication.status,
            suggestedRefundCents: adjudication.suggestedRefundCents,
            decidedRefundCents: adjudication.decidedRefundCents,
            decidedAt: adjudication.decidedAt?.toISOString() ?? null,
            decisionNotes: adjudication.decisionNotes,
            failureReason: adjudication.failureReason,
          }
        : null,
      refundability: {
        canRefund: blocked === null,
        reasonCode: blocked?.code ?? null,
        message: blocked?.message ?? null,
        willSettleAdjudication:
          adjudication?.status === RefundAdjudicationStatus.pending ||
          adjudication?.status === RefundAdjudicationStatus.failed,
      },
    };
  }

  private blockedReason(
    booking: Booking,
    remainingCents: number,
    adjudicationStatus: RefundAdjudicationStatus | null,
  ): { code: RefundBlockedReason; message: string } | null {
    if (adjudicationStatus === RefundAdjudicationStatus.settling) {
      return {
        code: 'settling_elsewhere',
        message:
          'Another admin is settling this refund from the queue right now. Refresh in a moment.',
      };
    }
    if (!booking.stripePaymentIntentId) {
      return {
        code: 'no_payment',
        message: 'This booking has no payment to refund.',
      };
    }
    if (
      booking.paymentStatus !== PaymentStatus.succeeded &&
      booking.paymentStatus !== PaymentStatus.partial_refund
    ) {
      return {
        code: 'not_captured',
        message: `This booking is ${booking.paymentStatus} — only a captured payment can be refunded.`,
      };
    }
    if (remainingCents <= 0) {
      return {
        code: 'fully_refunded',
        message: 'This booking has already been refunded in full.',
      };
    }
    return null;
  }

  /**
   * Issues a refund and records it, once.
   *
   * Three phases, deliberately: claim under a lock, call Stripe outside any
   * transaction, then record. The Stripe call is never inside a transaction —
   * holding a database lock across a network call to a payment provider is how
   * you end up with both a lock timeout and a charge.
   */
  async settleRefund(p: SettleRefundParams): Promise<SettleRefundResult> {
    // ── Phase 1: claim ──────────────────────────────────────────────────────
    const claim = await this.dataSource.transaction(async (manager) => {
      /*
       * Lock the BOOKING, not the adjudication. The adjudication is what the
       * queue path used to lock, which left the ad-hoc path free to run
       * alongside it. The booking is the row both doors have in common, so
       * locking it is what actually serialises them against each other.
       */
      const booking = await manager
        .getRepository(Booking)
        .createQueryBuilder('b')
        .setLock('pessimistic_write')
        .where('b.id = :id', { id: p.bookingId })
        .getOne();
      if (!booking) {
        throw new NotFoundException(`Booking ${p.bookingId} not found`);
      }

      const adjRepo = manager.getRepository(BookingRefundAdjudication);
      const adjudication = await adjRepo
        .createQueryBuilder('a')
        .setLock('pessimistic_write')
        .where('a.booking_id = :id', { id: p.bookingId })
        .getOne();

      if (p.source === 'adjudication') {
        if (!adjudication || adjudication.id !== p.adjudicationId) {
          throw new NotFoundException(
            `Refund adjudication ${p.adjudicationId} not found`,
          );
        }
        if (
          adjudication.status !== RefundAdjudicationStatus.pending &&
          adjudication.status !== RefundAdjudicationStatus.failed
        ) {
          throw new ConflictException(
            `Adjudication ${adjudication.id} is already ${adjudication.status}`,
          );
        }
      } else if (adjudication?.status === RefundAdjudicationStatus.settling) {
        throw new ConflictException(
          'This booking is being settled from the refund queue right now. Refresh and try again.',
        );
      }

      const already = booking.refundAmountCents ?? 0;
      if (
        p.expectedAlreadyRefundedCents !== undefined &&
        p.expectedAlreadyRefundedCents !== already
      ) {
        throw new ConflictException(
          `This booking has been refunded since you opened it (${already} cents refunded so far). Reload before refunding again.`,
        );
      }

      const remaining = booking.totalCents - already;
      if (p.amountCents < 0 || p.amountCents > remaining) {
        throw new BadRequestException(
          `Refund must be between 0 and ${remaining} cents for this booking`,
        );
      }

      /*
       * Gated on amount > 0 so a deliberate "nothing is owed" decision still
       * settles the queue item. Without this check `refundBookingPayment`
       * silently returns when there is no PaymentIntent, and the caller went
       * on to mark the adjudication settled, bump the refund total and email
       * the traveler that their refund was issued — with no money moved.
       */
      if (p.amountCents > 0) {
        if (!booking.stripePaymentIntentId) {
          throw new BadRequestException(
            `Booking ${booking.id} has no payment to refund`,
          );
        }
        if (
          booking.paymentStatus !== PaymentStatus.succeeded &&
          booking.paymentStatus !== PaymentStatus.partial_refund
        ) {
          throw new BadRequestException(
            `Booking ${booking.id} is ${booking.paymentStatus} — only a captured payment can be refunded`,
          );
        }
      }

      // An already-settled row is left alone: it records the decision that was
      // made, and this is a later top-up. `booking.refundAmountCents` remains
      // the single source of truth for the clamp either way.
      const claimable =
        adjudication !== null &&
        adjudication.status !== RefundAdjudicationStatus.settled;
      if (claimable) {
        await adjRepo.update(
          { id: adjudication.id },
          {
            status: RefundAdjudicationStatus.settling,
            decidedRefundCents: p.amountCents,
            decisionNotes: p.reason,
            decidedByAdminId: p.adminUserId,
            decidedAt: new Date(),
            failureReason: null,
          },
        );
      }

      return { booking, adjudication, claimed: claimable };
    });

    // ── Phase 2: Stripe, outside any transaction ────────────────────────────
    if (p.amountCents > 0) {
      try {
        // Always an explicit amount: a cart booking shares its PaymentIntent
        // with its siblings, so an omitted amount would refund the whole cart.
        await this.bookingsService.refundBookingPayment(
          claim.booking,
          p.amountCents,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.recordFailure(claim.adjudication?.id ?? null, {
          bookingId: p.bookingId,
          message,
        });
        this.logger.error(
          `Refund failed for booking ${p.bookingId} (${p.source}): ${message}`,
        );
        throw p.source === 'adjudication'
          ? new BadRequestException(
              `Refund failed at the payment provider: ${message}. The booking is flagged for manual review; you can retry this decision.`,
            )
          : new BadGatewayException(
              `Refund failed at the payment provider: ${message}. The booking is flagged for manual review.`,
            );
      }
    }

    // ── Phase 3: record ─────────────────────────────────────────────────────
    return this.recordSettlement(p, claim);
  }

  /** Marks a failed attempt and parks the booking for manual review. */
  private async recordFailure(
    adjudicationId: string | null,
    ctx: { bookingId: string; message: string },
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      if (adjudicationId) {
        await manager.getRepository(BookingRefundAdjudication).update(
          { id: adjudicationId },
          {
            status: RefundAdjudicationStatus.failed,
            failureReason: ctx.message,
          },
        );
      }
      await manager
        .getRepository(Booking)
        .update({ id: ctx.bookingId }, { status: BookingStatus.disputed });
    });
  }

  private async recordSettlement(
    p: SettleRefundParams,
    claim: {
      booking: Booking;
      adjudication: BookingRefundAdjudication | null;
      claimed: boolean;
    },
  ): Promise<SettleRefundResult> {
    let bookingCancelled = false;

    const totalRefundedCents = await this.dataSource.transaction(
      async (manager) => {
        const bookingRepo = manager.getRepository(Booking);

        /*
         * An atomic increment, never `read + write`. The queue path used to
         * compute the new total from a booking read before the Stripe call, so
         * an ad-hoc refund landing in that window was erased from the total —
         * and the next clamp then happily permitted refunding money that had
         * already been sent.
         */
        if (p.amountCents > 0) {
          await bookingRepo
            .createQueryBuilder()
            .update(Booking)
            .set({
              refundAmountCents: () =>
                `refund_amount_cents + ${Math.trunc(p.amountCents)}`,
            })
            .where('id = :id', { id: p.bookingId })
            .execute();
        }

        // Re-read so paymentStatus is derived from the true total, not the
        // copy this flow started with.
        const fresh = await bookingRepo.findOne({ where: { id: p.bookingId } });
        const total = fresh?.refundAmountCents ?? 0;
        const totalCents = fresh?.totalCents ?? claim.booking.totalCents;

        const paymentStatus =
          total <= 0
            ? PaymentStatus.succeeded
            : total >= totalCents
              ? PaymentStatus.refunded
              : PaymentStatus.partial_refund;

        const shouldCancel =
          Boolean(p.cancelIfOpen) &&
          fresh !== null &&
          OPEN_BOOKING_STATUSES.includes(fresh.status);
        bookingCancelled = shouldCancel;

        await bookingRepo.update(
          { id: p.bookingId },
          {
            paymentStatus,
            ...(shouldCancel
              ? {
                  status: BookingStatus.cancelled,
                  cancelledAt: new Date(),
                  // An admin cancelling on the traveler's behalf withholds
                  // nothing; a queue decision leaves the original
                  // `cancelled_by` (the traveler) in place.
                  cancelledBy: CancelledBy.admin,
                  cancelReason: p.reason,
                }
              : {}),
          },
        );

        if (claim.claimed && claim.adjudication) {
          await manager.getRepository(BookingRefundAdjudication).update(
            { id: claim.adjudication.id },
            {
              status: RefundAdjudicationStatus.settled,
              failureReason: null,
            },
          );
        }

        /*
         * Re-divide the money AFTER the adjudication is marked settled and the
         * status is written — both are inputs to the split.
         *
         * This must not be hung off the refund increment above: that only runs
         * when `amountCents > 0`, so an admin closing a disputed booking with a
         * $0 decision would flip it to `cancelled` and never re-settle, leaving
         * whatever the earlier failure wrote to leak into host payouts.
         */
        await this.bookingsService.applySettlement(manager, p.bookingId);

        return total;
      },
    );

    const fresh = await this.bookings.findOne({ where: { id: p.bookingId } });

    // Best-effort: the money has already moved, so a failed notification must
    // not surface as a failed decision. Both doors notify now — the ad-hoc
    // path used to tell the traveler nothing at all.
    try {
      await this.bookingsService.sendRefundSettledNotification(
        p.bookingId,
        p.amountCents,
      );
    } catch (err) {
      this.logger.warn(
        `Refund settled for booking ${p.bookingId} but notification failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    return {
      refundedCents: p.amountCents,
      totalRefundedCents,
      paymentStatus: fresh?.paymentStatus ?? PaymentStatus.succeeded,
      adjudicationId: claim.adjudication?.id ?? null,
      adjudicationOutcome: claim.adjudication
        ? claim.claimed
          ? 'settled'
          : 'top_up_audit_only'
        : 'none',
      bookingCancelled,
    };
  }
}
