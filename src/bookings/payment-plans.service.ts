import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  LessThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import {
  Booking,
  BookingPaymentPlan,
  BookingStatus,
} from './entities/booking.entity';
import {
  BookingInstallment,
  InstallmentStatus,
} from './entities/booking-installment.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { StripeService } from '../services/stripe/stripe.service';
import { TwilioService } from '../services/twilio/twilio.service';
import { PushService } from '../services/push/push.service';
import {
  PushChannel,
  travelerBookingPushData,
} from '../services/push/push-types';
import {
  addDays,
  buildPaymentSchedule,
  normalizePlanSettings,
  PaymentSchedule,
  toIsoDate,
} from './payment-plan';

/** Days a declined payment waits before the next automatic try. */
export const RETRY_AFTER_DAYS = 2;
/** Automatic tries per payment before we stop and wait for the traveler. */
export const MAX_AUTO_ATTEMPTS = 3;
/**
 * How long past the balance due date an unpaid plan is kept open for the
 * traveler to pay, before the booking is cancelled under the plan's terms.
 */
export const GRACE_DAYS = 7;
/** Reminder this many days before each automatic payment. */
export const REMINDER_DAYS = 3;

export interface InstallmentView {
  id: string;
  seq: number;
  amountCents: number;
  dueDate: string;
  status: string;
  paidAt: string | null;
  lastError: string | null;
  refundedCents: number;
}

export interface PaymentPlanView {
  tripTotalCents: number;
  paidCents: number;
  remainingCents: number;
  hostDepositCents: number;
  balanceDueDate: string;
  /** Payment the traveler should act on now (declined, overdue), if any. */
  actionNeededInstallmentId: string | null;
  payments: InstallmentView[];
}

const fmt = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

@Injectable()
export class PaymentPlansService {
  private readonly logger = new Logger(PaymentPlansService.name);

  constructor(
    @InjectRepository(BookingInstallment)
    private readonly installments: Repository<BookingInstallment>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly stripe: StripeService,
    private readonly twilio: TwilioService,
    private readonly push: PushService,
    private readonly dataSource: DataSource,
  ) {}

  static today(now = new Date()): string {
    return toIsoDate(now);
  }

  // ─── CHECKOUT ──────────────────────────────────────────────────────────────

  /** The schedule a traveler would agree to for this listing and trip, or null. */
  scheduleFor(
    property: Pick<Property, 'paymentPlan'>,
    tripTotalCents: number,
    serviceFeesCents: number,
    checkInDate: string,
    now = new Date(),
  ): PaymentSchedule | null {
    return buildPaymentSchedule({
      tripTotalCents,
      serviceFeesCents,
      settings: normalizePlanSettings(property.paymentPlan),
      checkInDate,
      today: PaymentPlansService.today(now),
    });
  }

  async preview(
    propertyId: string,
    checkInDate: string,
    tripTotalCents: number,
    serviceFeesCents: number,
  ): Promise<PaymentSchedule | null> {
    const property = await this.properties.findOne({
      where: { id: propertyId },
      select: ['id', 'paymentPlan'],
    });
    if (!property) throw new NotFoundException('Listing not found');
    return this.scheduleFor(
      property,
      tripTotalCents,
      serviceFeesCents,
      checkInDate,
    );
  }

  /**
   * Turns a just-reserved booking into a payment-plan booking, inside the
   * booking's own transaction: only the first charge is collected at checkout,
   * the deposit is frozen into the cancellation terms as non-refundable, and
   * every later payment is written to `booking_installments`.
   */
  async attach(
    manager: EntityManager,
    booking: Booking,
    schedule: PaymentSchedule,
    stripeCustomerId: string,
  ): Promise<void> {
    const plan: BookingPaymentPlan = {
      tripTotalCents: schedule.tripTotalCents,
      firstChargeCents: schedule.firstChargeCents,
      hostDepositCents: schedule.hostDepositCents,
      balanceDueDate: schedule.balanceDueDate,
      agreedAt: new Date().toISOString(),
      paymentMethodId: null,
      stripeCustomerId,
    };

    // The host's deposit is non-refundable under a plan whatever the listing's
    // own policy says. Settlement reads the deposit off this snapshot.
    const snapshot = {
      ...(booking.cancellationPolicySnapshot ?? {}),
    } as Record<string, unknown>;
    snapshot['nonRefundableDepositCents'] = Math.max(
      Number(snapshot['nonRefundableDepositCents']) || 0,
      schedule.hostDepositCents,
    );
    if (!snapshot['mode']) snapshot['mode'] = 'preset';

    await manager.update(Booking, booking.id, {
      totalCents: schedule.firstChargeCents,
      paymentPlan: plan,
      cancellationPolicySnapshot: snapshot as any,
    });
    booking.totalCents = schedule.firstChargeCents;
    booking.paymentPlan = plan;
    booking.cancellationPolicySnapshot = snapshot;

    const today = PaymentPlansService.today();
    await manager.insert(BookingInstallment, [
      {
        bookingId: booking.id,
        seq: 0,
        amountCents: schedule.firstChargeCents,
        dueDate: today,
        status: InstallmentStatus.scheduled,
      },
      ...schedule.installments.map((p) => ({
        bookingId: booking.id,
        seq: p.seq,
        amountCents: p.amountCents,
        dueDate: p.dueDate,
        status: InstallmentStatus.scheduled,
      })),
    ]);
  }

  async setDepositPaymentIntent(
    bookingId: string,
    paymentIntentId: string,
  ): Promise<void> {
    await this.installments.update(
      { bookingId, seq: 0 },
      { stripePaymentIntentId: paymentIntentId },
    );
  }

  /**
   * The deposit settled (webhook, or found settled by the daily job). Marks
   * payment 0 paid and remembers the card it was paid with for the rest.
   */
  async markDepositPaid(bookingId: string): Promise<void> {
    const booking = await this.bookings.findOne({ where: { id: bookingId } });
    if (!booking?.paymentPlan || !booking.stripePaymentIntentId) return;
    const deposit = await this.installments.findOne({
      where: { bookingId, seq: 0 },
    });
    if (!deposit) return;

    if (deposit.status !== InstallmentStatus.paid) {
      await this.installments.update(deposit.id, {
        status: InstallmentStatus.paid,
        paidAt: new Date(),
        stripePaymentIntentId: booking.stripePaymentIntentId,
      });
    }
    if (!booking.paymentPlan.paymentMethodId) {
      const pm = await this.stripe
        .paymentMethodOf(booking.stripePaymentIntentId)
        .catch(() => null);
      if (pm) {
        await this.bookings.update(booking.id, {
          paymentPlan: { ...booking.paymentPlan, paymentMethodId: pm },
        });
      }
    }
  }

  // ─── TRAVELER VIEW / PAY NOW ───────────────────────────────────────────────

  async viewFor(booking: Booking): Promise<PaymentPlanView | null> {
    if (!booking.paymentPlan) return null;
    const rows = await this.installments.find({
      where: { bookingId: booking.id },
      order: { seq: 'ASC' },
    });
    const paidCents = rows
      .filter((r) => r.status === InstallmentStatus.paid)
      .reduce((a, r) => a + r.amountCents, 0);
    const today = PaymentPlansService.today();
    const action = rows.find(
      (r) =>
        r.seq > 0 &&
        (r.status === InstallmentStatus.failed ||
          (r.status === InstallmentStatus.scheduled && r.dueDate < today)),
    );
    return {
      tripTotalCents: booking.paymentPlan.tripTotalCents,
      paidCents,
      remainingCents: Math.max(
        0,
        booking.paymentPlan.tripTotalCents - paidCents,
      ),
      hostDepositCents: booking.paymentPlan.hostDepositCents,
      balanceDueDate: booking.paymentPlan.balanceDueDate,
      actionNeededInstallmentId:
        booking.status === BookingStatus.confirmed
          ? (action?.id ?? null)
          : null,
      payments: rows.map((r) => ({
        id: r.id,
        seq: r.seq,
        amountCents: r.amountCents,
        dueDate: r.dueDate,
        status: r.status,
        paidAt: r.paidAt ? r.paidAt.toISOString() : null,
        lastError: r.status === InstallmentStatus.failed ? r.lastError : null,
        refundedCents: r.refundedCents,
      })),
    };
  }

  async viewForTraveler(
    travelerId: string,
    bookingId: string,
  ): Promise<PaymentPlanView | null> {
    const booking = await this.bookings.findOne({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.travelerId !== travelerId) {
      throw new ForbiddenException('Not your booking');
    }
    return this.viewFor(booking);
  }

  /**
   * Pay one upcoming or declined payment now, with the Payment Sheet — so a
   * traveler whose card was declined can use a different one. The new card is
   * saved and becomes the card for the remaining payments.
   */
  async payNow(
    travelerId: string,
    bookingId: string,
    installmentId: string,
  ): Promise<{ stripeClientSecret: string; stripePaymentIntentId: string }> {
    const booking = await this.bookings.findOne({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.travelerId !== travelerId) {
      throw new ForbiddenException('Not your booking');
    }
    if (!booking.paymentPlan || booking.status !== BookingStatus.confirmed) {
      throw new BadRequestException('This booking has no payment to make.');
    }
    const row = await this.installments.findOne({
      where: { id: installmentId, bookingId },
    });
    if (!row || row.seq === 0) throw new NotFoundException('Payment not found');
    if (
      row.status !== InstallmentStatus.scheduled &&
      row.status !== InstallmentStatus.failed
    ) {
      throw new BadRequestException('This payment is already taken care of.');
    }

    // Keep the daily job away from this payment while the traveler pays it.
    await this.installments.update(row.id, {
      nextAttemptAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const { id, clientSecret } = await this.stripe.createPaymentIntent(
      row.amountCents,
      booking.currency || 'usd',
      this.installmentMetadata(booking, row),
      {
        allowRedirects: false,
        customerId: booking.paymentPlan.stripeCustomerId,
        saveCardForLater: true,
      },
    );
    return { stripeClientSecret: clientSecret, stripePaymentIntentId: id };
  }

  private installmentMetadata(
    booking: Booking,
    row: BookingInstallment,
  ): Record<string, string> {
    // Deliberately NOT `bookingId`: the webhook treats a PaymentIntent with a
    // `bookingId` as the booking's checkout payment, and a declined one would
    // cancel the whole booking.
    return {
      installmentId: row.id,
      planBookingId: booking.id,
      travelerId: booking.travelerId,
      seq: String(row.seq),
    };
  }

  // ─── WEBHOOK ───────────────────────────────────────────────────────────────

  /**
   * An installment PaymentIntent settled — paid by the daily job or by the
   * traveler from the app. Idempotent, and safe against every race:
   *   • already paid by another PaymentIntent → refund this one (no double charge)
   *   • booking ended meanwhile → refund this one
   */
  async onInstallmentSucceeded(
    installmentId: string,
    paymentIntentId: string,
  ): Promise<void> {
    let refundThis = false;
    let bookingId: string | null = null;

    await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(BookingInstallment, {
        where: { id: installmentId },
      });
      if (!row) return;
      bookingId = row.bookingId;
      const booking = await m
        .getRepository(Booking)
        .createQueryBuilder('b')
        .setLock('pessimistic_write')
        .where('b.id = :id', { id: row.bookingId })
        .getOne();
      if (!booking?.paymentPlan) return;

      if (row.status === InstallmentStatus.paid) {
        if (row.stripePaymentIntentId !== paymentIntentId) refundThis = true;
        return;
      }
      if (booking.status !== BookingStatus.confirmed) {
        refundThis = true;
        await m.update(BookingInstallment, row.id, {
          status: InstallmentStatus.cancelled,
        });
        return;
      }

      await m.update(BookingInstallment, row.id, {
        status: InstallmentStatus.paid,
        paidAt: new Date(),
        stripePaymentIntentId: paymentIntentId,
        lastError: null,
        nextAttemptAt: null,
      });
      await m.update(Booking, booking.id, {
        totalCents: booking.totalCents + row.amountCents,
      });
    });

    if (refundThis) {
      this.logger.warn(
        `Installment ${installmentId}: extra payment ${paymentIntentId} refunded`,
      );
      await this.stripe
        .refundPaymentIntent(
          paymentIntentId,
          undefined,
          bookingId ? { bookingId, installmentId } : { installmentId },
        )
        .catch((e) =>
          this.logger.error(`Could not refund ${paymentIntentId}`, e),
        );
      return;
    }

    // A traveler-paid card becomes the card for the rest of the plan.
    if (bookingId) {
      const booking = await this.bookings.findOne({ where: { id: bookingId } });
      const pm = await this.stripe
        .paymentMethodOf(paymentIntentId)
        .catch(() => null);
      if (
        booking?.paymentPlan &&
        pm &&
        pm !== booking.paymentPlan.paymentMethodId
      ) {
        await this.bookings.update(booking.id, {
          paymentPlan: { ...booking.paymentPlan, paymentMethodId: pm },
        });
      }
    }
  }

  // ─── REFUNDS ───────────────────────────────────────────────────────────────

  /**
   * Refunds money from a plan booking. A plan's payments sit on several
   * PaymentIntents, so the refund is spread across them, newest first.
   * `amountCents` undefined means everything collected that isn't refunded yet.
   *
   * Stops at what was collected, so a policy computed against the full price
   * can never refund money that was never charged.
   */
  async refund(booking: Booking, amountCents?: number): Promise<void> {
    await this.markDepositPaid(booking.id);
    const paid = await this.installments.find({
      where: { bookingId: booking.id, status: InstallmentStatus.paid },
      order: { seq: 'DESC' },
    });
    const available = paid.reduce(
      (a, r) => a + (r.amountCents - r.refundedCents),
      0,
    );
    let left = Math.min(amountCents ?? available, available);
    if (amountCents !== undefined && amountCents > available) {
      this.logger.warn(
        `Booking ${booking.id}: refund of ${amountCents} capped at ${available} collected`,
      );
    }

    for (const row of paid) {
      if (left <= 0) break;
      const room = row.amountCents - row.refundedCents;
      if (room <= 0 || !row.stripePaymentIntentId) continue;
      const take = Math.min(room, left);
      await this.stripe.refundPaymentIntent(row.stripePaymentIntentId, take, {
        bookingId: booking.id,
        installmentId: row.id,
      });
      await this.installments.update(row.id, {
        refundedCents: row.refundedCents + take,
      });
      left -= take;
    }

    // Future payments are not touched here: a refund can be a goodwill partial
    // refund on a live booking. Cancelled bookings stop being charged because
    // `chargeOne` only ever charges a confirmed booking.
  }

  // ─── DAILY JOB ─────────────────────────────────────────────────────────────

  /** Stops future payments on plan bookings that have ended. */
  async cancelPaymentsOfEndedBookings(): Promise<number> {
    const res = await this.dataSource.query(
      `UPDATE booking_installments i
          SET status = 'cancelled', updated_at = now()
         FROM bookings b
        WHERE b.id = i.booking_id
          AND i.status IN ('scheduled', 'failed')
          AND i.seq > 0
          AND b.status IN ('cancelled', 'completed', 'disputed')`,
    );
    return Array.isArray(res) ? Number(res[1] ?? 0) : 0;
  }

  /** Deposits whose webhook we missed. */
  async reconcileDeposits(): Promise<void> {
    const rows = await this.installments
      .createQueryBuilder('i')
      .innerJoin(Booking, 'b', 'b.id = i.booking_id')
      .where('i.seq = 0')
      .andWhere('i.status = :s', { s: InstallmentStatus.scheduled })
      .andWhere('b.payment_status IN (:...ps)', {
        ps: ['succeeded', 'partial_refund', 'refunded'],
      })
      .select('i.booking_id', 'bookingId')
      .getRawMany<{ bookingId: string }>();
    for (const r of rows) {
      await this.markDepositPaid(r.bookingId).catch((e) =>
        this.logger.error(`Deposit reconcile failed for ${r.bookingId}`, e),
      );
    }
  }

  /** Charges every payment that is due today (or overdue and due a retry). */
  async chargeDuePayments(now = new Date()): Promise<{
    charged: number;
    declined: number;
  }> {
    const today = PaymentPlansService.today(now);
    const due = await this.installments.find({
      where: [
        {
          status: InstallmentStatus.scheduled,
          dueDate: LessThanOrEqual(today),
          seq: Not(0),
          nextAttemptAt: IsNull(),
        },
        {
          status: InstallmentStatus.scheduled,
          dueDate: LessThanOrEqual(today),
          seq: Not(0),
          nextAttemptAt: LessThanOrEqual(now),
        },
        {
          status: InstallmentStatus.failed,
          nextAttemptAt: LessThanOrEqual(now),
        },
      ],
      order: { dueDate: 'ASC', seq: 'ASC' },
      take: 200,
    });

    let charged = 0;
    let declined = 0;
    for (const row of due) {
      try {
        const outcome = await this.chargeOne(row.id, now);
        if (outcome === 'paid') charged++;
        if (outcome === 'declined') declined++;
      } catch (e) {
        this.logger.error(`Installment ${row.id}: charge crashed`, e);
      }
    }
    return { charged, declined };
  }

  /**
   * Charges one payment to the saved card. The booking row is locked for the
   * whole attempt, so a cancellation can't run halfway through a charge.
   */
  async chargeOne(
    installmentId: string,
    now = new Date(),
  ): Promise<'paid' | 'declined' | 'skipped'> {
    let outcome: 'paid' | 'declined' | 'skipped' = 'skipped';
    type Note = { booking: Booking; row: BookingInstallment };
    const notes: { paid: Note | null; declined: Note | null } = {
      paid: null,
      declined: null,
    };

    await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(BookingInstallment, {
        where: { id: installmentId },
      });
      if (
        !row ||
        (row.status !== InstallmentStatus.scheduled &&
          row.status !== InstallmentStatus.failed)
      ) {
        return;
      }
      const booking = await m
        .getRepository(Booking)
        .createQueryBuilder('b')
        .setLock('pessimistic_write')
        .where('b.id = :id', { id: row.bookingId })
        .getOne();
      if (!booking?.paymentPlan) return;

      // A request still waiting on the host is charged once it's approved.
      if (
        booking.status === BookingStatus.pending ||
        booking.status === BookingStatus.awaiting_host
      ) {
        return;
      }
      if (booking.status !== BookingStatus.confirmed) {
        await m.update(BookingInstallment, row.id, {
          status: InstallmentStatus.cancelled,
        });
        return;
      }

      const pm = booking.paymentPlan.paymentMethodId;
      const attempt = row.attemptCount + 1;
      const result = pm
        ? await this.stripe.chargeSavedCard({
            amountCents: row.amountCents,
            currency: booking.currency || 'usd',
            customerId: booking.paymentPlan.stripeCustomerId,
            paymentMethodId: pm,
            metadata: this.installmentMetadata(booking, row),
            idempotencyKey: `installment-${row.id}-${attempt}`,
            description: `RideJoy payment ${row.seq} for booking ${booking.id}`,
          })
        : ({
            ok: false,
            paymentIntentId: null,
            message: 'No saved card on file',
            code: 'no_card',
          } as const);

      if (result.ok) {
        await m.update(BookingInstallment, row.id, {
          status: InstallmentStatus.paid,
          paidAt: now,
          stripePaymentIntentId: result.paymentIntentId,
          attemptCount: attempt,
          lastError: null,
          nextAttemptAt: null,
        });
        await m.update(Booking, booking.id, {
          totalCents: booking.totalCents + row.amountCents,
        });
        outcome = 'paid';
        notes.paid = { booking, row };
        return;
      }

      // Declined. Retry in a couple of days, a few times; after that wait for
      // the traveler to pay from the app until the grace period runs out.
      const retry = attempt < MAX_AUTO_ATTEMPTS;
      await m.update(BookingInstallment, row.id, {
        status: InstallmentStatus.failed,
        attemptCount: attempt,
        lastError: friendlyDecline(result.code, result.message),
        stripePaymentIntentId:
          result.paymentIntentId ?? row.stripePaymentIntentId,
        nextAttemptAt: retry
          ? new Date(now.getTime() + RETRY_AFTER_DAYS * 24 * 60 * 60 * 1000)
          : null,
      });
      outcome = 'declined';
      notes.declined = { booking, row };
    });

    if (notes.paid) await this.sendReceipt(notes.paid.booking, notes.paid.row);
    if (notes.declined) {
      await this.sendDeclined(notes.declined.booking, notes.declined.row);
    }
    return outcome;
  }

  /**
   * Plan bookings still owing money GRACE_DAYS after the balance due date.
   * The caller cancels each one under the listing's cancellation policy, as a
   * traveler cancellation — the host keeps the deposit.
   */
  async lapsedBookings(now = new Date()): Promise<Booking[]> {
    const cutoff = addDays(PaymentPlansService.today(now), -GRACE_DAYS);
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT DISTINCT b.id
         FROM bookings b
         JOIN booking_installments i ON i.booking_id = b.id
        WHERE b.payment_plan IS NOT NULL
          AND b.status = 'confirmed'
          AND i.seq > 0
          AND i.status IN ('scheduled', 'failed')
          AND i.due_date <= $1::date
          AND (b.payment_plan->>'balanceDueDate')::date <= $1::date`,
      [cutoff],
    );
    if (rows.length === 0) return [];
    return this.bookings.find({ where: { id: In(rows.map((r) => r.id)) } });
  }

  /** "Heads up" texts a few days before each automatic payment. */
  async sendReminders(now = new Date()): Promise<number> {
    const target = addDays(PaymentPlansService.today(now), REMINDER_DAYS);
    const rows = await this.installments
      .createQueryBuilder('i')
      .innerJoin(Booking, 'b', 'b.id = i.booking_id')
      .where('i.status = :s', { s: InstallmentStatus.scheduled })
      .andWhere('i.seq > 0')
      .andWhere('i.reminder_sent_at IS NULL')
      .andWhere('i.due_date <= :target', { target })
      .andWhere('i.due_date > :today', {
        today: PaymentPlansService.today(now),
      })
      .andWhere('b.status = :c', { c: BookingStatus.confirmed })
      .getMany();
    for (const row of rows) {
      const booking = await this.bookings.findOne({
        where: { id: row.bookingId },
      });
      if (!booking) continue;
      const title = await this.tripTitle(booking);
      await this.notifyTraveler(
        booking,
        'Payment coming up',
        `RideJoy: Heads up! Your ${fmt(row.amountCents)} payment for ${title} will be charged to your saved card on ${prettyDate(row.dueDate)}.`,
      );
      await this.installments.update(row.id, { reminderSentAt: now });
    }
    return rows.length;
  }

  private async sendReceipt(booking: Booking, row: BookingInstallment) {
    const title = await this.tripTitle(booking);
    const view = await this.viewFor({
      ...booking,
      totalCents: booking.totalCents,
    });
    const left = view?.remainingCents ?? 0;
    await this.notifyTraveler(
      booking,
      'Payment received',
      `RideJoy: Thank you! We received your ${fmt(row.amountCents)} payment for ${title}. ` +
        (left > 0 ? `${fmt(left)} to go.` : `Your trip is paid in full! 🎉`),
    );
  }

  private async sendDeclined(booking: Booking, row: BookingInstallment) {
    const title = await this.tripTitle(booking);
    await this.notifyTraveler(
      booking,
      'Payment declined',
      `RideJoy: Your ${fmt(row.amountCents)} payment for ${title} didn't go through. ` +
        `Open your trip in the RideJoy app to pay with another card. ` +
        `If it's not paid by ${prettyDate(addDays(booking.paymentPlan!.balanceDueDate, GRACE_DAYS))}, the booking will be cancelled and the deposit kept.`,
    );
  }

  private async notifyTraveler(booking: Booking, title: string, text: string) {
    const traveler = await this.users.findOne({
      where: { id: booking.travelerId },
      select: ['id', 'phone'],
    });
    if (traveler?.phone) await this.twilio.sendSms(traveler.phone, text);
    await this.push
      .sendToUser(booking.travelerId, {
        title,
        body: text.replace(/^RideJoy: /, ''),
        data: travelerBookingPushData('updated', booking.id),
        channel: PushChannel.bookings,
      })
      .catch(() => 0);
  }

  private async tripTitle(booking: Booking): Promise<string> {
    if (!booking.propertyId) return 'your trip';
    const p = await this.properties.findOne({
      where: { id: booking.propertyId },
      select: ['id', 'title'],
    });
    return p?.title ? `"${p.title}"` : 'your trip';
  }
}

function prettyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function friendlyDecline(code: string | null, message: string): string {
  switch (code) {
    case 'insufficient_funds':
      return 'Declined: insufficient funds';
    case 'expired_card':
      return 'Declined: the card has expired';
    case 'authentication_required':
    case 'requires_action':
      return 'Your bank needs you to confirm this payment in the app';
    case 'no_card':
      return 'No saved card on file';
    default:
      return `Declined: ${message}`.slice(0, 290);
  }
}
