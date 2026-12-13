/**
 * Payment plans against a real Postgres. Skipped unless PLAN_TEST_DB_URL is set
 * (a throwaway database — the tables are created from scratch), e.g.
 *
 *   PLAN_TEST_DB_URL=postgres://user@localhost:5432/plantest npx jest payment-plans.db
 *
 * Stripe, SMS and push are fakes; the database and the migration are real.
 */
import { DataSource } from 'typeorm';
import { Booking, BookingStatus } from './entities/booking.entity';
import {
  BookingInstallment,
  InstallmentStatus,
} from './entities/booking-installment.entity';
import { PaymentPlans1792000000000 } from '../migrations/1792000000000-PaymentPlans';
import { PaymentPlansService, GRACE_DAYS } from './payment-plans.service';
import { addDays } from './payment-plan';

const url = process.env.PLAN_TEST_DB_URL;
const maybe = url ? describe : describe.skip;

maybe('PaymentPlansService (database)', () => {
  let ds: DataSource;
  let svc: PaymentPlansService;
  const charges: any[] = [];
  const refunds: any[] = [];
  const texts: string[] = [];
  let declineNext = false;

  const stripe = {
    paymentMethodOf: jest.fn(async () => 'pm_card'),
    chargeSavedCard: jest.fn(async (p: any) => {
      charges.push(p);
      if (declineNext) {
        declineNext = false;
        return {
          ok: false,
          paymentIntentId: 'pi_declined',
          message: 'Your card was declined.',
          code: 'card_declined',
        };
      }
      return {
        ok: true,
        paymentIntentId: `pi_inst_${charges.length}`,
        status: 'succeeded',
      };
    }),
    refundPaymentIntent: jest.fn(async (pi: string, amount?: number) => {
      refunds.push({ pi, amount });
    }),
    createPaymentIntent: jest.fn(async () => ({
      id: 'pi_paynow',
      clientSecret: 'pi_paynow_secret',
    })),
  };

  beforeAll(async () => {
    // bookings comes from the entity; properties/users are stubbed to the
    // columns this service reads; the plan tables come from the migration.
    const boot = new DataSource({
      type: 'postgres',
      url,
      entities: [Booking],
      synchronize: true,
      dropSchema: true,
    });
    await boot.initialize();
    await boot.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await boot.query(
      `CREATE TABLE properties (id uuid PRIMARY KEY, title text)`,
    );
    await boot.query(`CREATE TABLE users (id uuid PRIMARY KEY, phone text)`);
    const qr = boot.createQueryRunner();
    await new PaymentPlans1792000000000().up(qr);
    await qr.release();
    await boot.destroy();

    ds = new DataSource({
      type: 'postgres',
      url,
      entities: [Booking, BookingInstallment],
      synchronize: false,
    });
    await ds.initialize();

    const fakeRepo = (rows: Record<string, any>) => ({
      findOne: async ({ where }: any) => rows[where.id] ?? null,
    });
    svc = new PaymentPlansService(
      ds.getRepository(BookingInstallment),
      ds.getRepository(Booking),
      fakeRepo({
        p1: {
          id: 'p1',
          title: 'Scottish Borders Ride',
          paymentPlan: {
            enabled: true,
            depositCents: 50000,
            balanceDueDays: 60,
          },
        },
      }) as any,
      fakeRepo({
        '00000000-0000-0000-0000-000000000001': {
          id: '00000000-0000-0000-0000-000000000001',
          phone: '+15555550100',
        },
      }) as any,
      stripe as any,
      { sendSms: async (_: string, t: string) => texts.push(t) } as any,
      {
        sendToUser: async (_: string, p: any) => {
          texts.push(`push:${p.title}`);
          return 1;
        },
      } as any,
      ds,
    );
  });

  afterAll(async () => {
    await ds?.destroy();
  });

  async function newPlanBooking(today: Date) {
    const repo = ds.getRepository(Booking);
    const b = await repo.save(
      repo.create({
        travelerId: '00000000-0000-0000-0000-000000000001',
        status: BookingStatus.pending,
        bookingType: 'instant',
        paymentStatus: 'pending',
        hostApprovalStatus: 'not_required',
        totalCents: 543_500,
        serviceFeesCents: 25_881,
        baseAmountCents: 517_619,
        currency: 'usd',
        checkInDate: '2027-07-20',
        checkOutDate: '2027-07-27',
        stripePaymentIntentId: 'pi_deposit',
        cancellationPolicySnapshot: {
          mode: 'preset',
          preset: 'moderate',
          nonRefundableDepositCents: 0,
        },
      } as any),
    );
    const schedule = svc.scheduleFor(
      {
        paymentPlan: { enabled: true, depositCents: 50000, balanceDueDays: 60 },
      } as any,
      b.totalCents,
      b.serviceFeesCents,
      b.checkInDate!,
      today,
    )!;
    await ds.transaction((m) => svc.attach(m, b, schedule, 'cus_1'));
    await svc.setDepositPaymentIntent(b.id, 'pi_deposit');
    return { booking: b, schedule };
  }

  it('runs a plan from deposit to paid in full, then refunds across every payment', async () => {
    const today = new Date('2026-11-22T15:00:00Z');
    const { booking, schedule } = await newPlanBooking(today);

    let row = await ds
      .getRepository(Booking)
      .findOneByOrFail({ id: booking.id });
    expect(row.totalCents).toBe(75_881);
    expect(row.paymentPlan?.tripTotalCents).toBe(543_500);
    expect(
      (row.cancellationPolicySnapshot as any).nonRefundableDepositCents,
    ).toBe(50_000);
    expect(
      await ds
        .getRepository(BookingInstallment)
        .countBy({ bookingId: booking.id }),
    ).toBe(7);

    // Deposit settles; booking confirmed.
    await ds
      .getRepository(Booking)
      .update(booking.id, {
        status: BookingStatus.confirmed,
        paymentStatus: 'succeeded' as any,
      });
    await svc.markDepositPaid(booking.id);
    row = await ds.getRepository(Booking).findOneByOrFail({ id: booking.id });
    expect(row.paymentPlan?.paymentMethodId).toBe('pm_card');

    // Nothing is due yet.
    expect(await svc.chargeDuePayments(today)).toEqual({
      charged: 0,
      declined: 0,
    });

    // Reminder 3 days before the first payment.
    texts.length = 0;
    const first = schedule.installments[0];
    expect(
      await svc.sendReminders(
        new Date(`${addDays(first.dueDate, -3)}T15:00:00Z`),
      ),
    ).toBe(1);
    expect(texts[0]).toContain('Heads up');

    // First payment day: charged, total grows, receipt goes out.
    texts.length = 0;
    expect(
      await svc.chargeDuePayments(new Date(`${first.dueDate}T15:00:00Z`)),
    ).toEqual({ charged: 1, declined: 0 });
    row = await ds.getRepository(Booking).findOneByOrFail({ id: booking.id });
    expect(row.totalCents).toBe(75_881 + first.amountCents);
    expect(texts.join(' ')).toContain('We received');

    // Second payment is declined, then retried two days later and goes through.
    const second = schedule.installments[1];
    declineNext = true;
    texts.length = 0;
    expect(
      await svc.chargeDuePayments(new Date(`${second.dueDate}T15:00:00Z`)),
    ).toEqual({ charged: 0, declined: 1 });
    expect(texts.join(' ')).toContain("didn't go through");
    const view = await svc.viewFor(row);
    expect(view?.actionNeededInstallmentId).toBeTruthy();
    expect(
      await svc.chargeDuePayments(
        new Date(`${addDays(second.dueDate, 1)}T15:00:00Z`),
      ),
    ).toEqual({ charged: 0, declined: 0 });
    expect(
      await svc.chargeDuePayments(
        new Date(`${addDays(second.dueDate, 2)}T16:00:00Z`),
      ),
    ).toEqual({ charged: 1, declined: 0 });

    // Every remaining payment by the due date.
    await svc.chargeDuePayments(
      new Date(`${schedule.balanceDueDate}T15:00:00Z`),
    );
    row = await ds.getRepository(Booking).findOneByOrFail({ id: booking.id });
    expect(row.totalCents).toBe(543_500);
    expect((await svc.viewFor(row))?.remainingCents).toBe(0);

    // A late webhook for a payment that is already paid by another charge is refunded.
    const paidRow = await ds
      .getRepository(BookingInstallment)
      .findOneByOrFail({ bookingId: booking.id, seq: 1 });
    refunds.length = 0;
    await svc.onInstallmentSucceeded(paidRow.id, 'pi_duplicate');
    expect(refunds).toEqual([{ pi: 'pi_duplicate', amount: undefined }]);

    // A partial refund comes off the newest payments first, never more than collected.
    refunds.length = 0;
    await svc.refund(row, 200_000);
    expect(refunds.reduce((a, r) => a + r.amount, 0)).toBe(200_000);
    expect(refunds[0].pi).not.toBe('pi_deposit');
    refunds.length = 0;
    await svc.refund(row, 10_000_000);
    expect(refunds.reduce((a, r) => a + r.amount, 0)).toBe(543_500 - 200_000);
    expect(refunds.some((r) => r.pi === 'pi_deposit')).toBe(true);
  });

  it('stops charging when the booking is cancelled, and flags plans left unpaid past the grace period', async () => {
    const today = new Date('2026-11-22T15:00:00Z');
    const a = await newPlanBooking(today);
    const b = await newPlanBooking(today);
    for (const x of [a, b]) {
      await ds
        .getRepository(Booking)
        .update(x.booking.id, {
          status: BookingStatus.confirmed,
          paymentStatus: 'succeeded' as any,
        });
      await svc.markDepositPaid(x.booking.id);
    }
    await ds
      .getRepository(Booking)
      .update(a.booking.id, { status: BookingStatus.cancelled });

    // b never pays: every attempt declines.
    stripe.chargeSavedCard.mockImplementation(async (p: any) => {
      charges.push(p);
      if (p.metadata.planBookingId === b.booking.id) {
        return {
          ok: false,
          paymentIntentId: null,
          message: 'Your card was declined.',
          code: 'card_declined',
        };
      }
      return {
        ok: true,
        paymentIntentId: `pi_x_${charges.length}`,
        status: 'succeeded',
      };
    });

    const due = new Date(`${a.schedule.installments[0].dueDate}T15:00:00Z`);
    charges.length = 0;
    await svc.chargeDuePayments(due);
    expect(
      charges.every((c) => c.metadata.planBookingId !== a.booking.id),
    ).toBe(true);
    const aRows = await ds
      .getRepository(BookingInstallment)
      .findBy({ bookingId: a.booking.id });
    expect(aRows.find((r) => r.seq === 1)?.status).toBe(
      InstallmentStatus.cancelled,
    );

    expect(
      await svc.lapsedBookings(
        new Date(`${b.schedule.balanceDueDate}T15:00:00Z`),
      ),
    ).toHaveLength(0);
    const lapsed = await svc.lapsedBookings(
      new Date(`${addDays(b.schedule.balanceDueDate, GRACE_DAYS)}T15:00:00Z`),
    );
    expect(lapsed.map((x) => x.id)).toEqual([b.booking.id]);

    // Automatic retries stop after three declines.
    const first = await ds
      .getRepository(BookingInstallment)
      .findOneByOrFail({ bookingId: b.booking.id, seq: 1 });
    expect(first.attemptCount).toBe(1);
    for (const d of [2, 4, 6]) {
      await svc.chargeDuePayments(
        new Date(`${addDays(first.dueDate, d)}T16:00:00Z`),
      );
    }
    const after = await ds
      .getRepository(BookingInstallment)
      .findOneByOrFail({ id: first.id });
    expect(after.attemptCount).toBe(3);
    expect(after.nextAttemptAt).toBeNull();
  });
});
