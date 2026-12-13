/**
 * The website's booking tabs against a real Postgres. Skipped unless
 * PLAN_TEST_DB_URL is set (same scratch database as payment-plans.db.spec).
 */
import { DataSource } from 'typeorm';
import { Booking } from './entities/booking.entity';
import { BookingsService, HOST_BOOKINGS_VIEWS, hostEarningsFor } from './bookings.service';

const url = process.env.PLAN_TEST_DB_URL;
const maybe = url ? describe : describe.skip;

const HOST = '00000000-0000-0000-0000-0000000000aa';
const OTHER = '00000000-0000-0000-0000-0000000000bb';
const day = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

describe('hostEarningsFor', () => {
  it('takes the host fee off the subtotal', () => {
    expect(hostEarningsFor(20000, 3)).toEqual({ subtotalCents: 20000, hostFeePercent: 3, hostFeeCents: 600, payoutCents: 19400 });
  });
});

maybe('host booking views (database)', () => {
  let ds: DataSource;
  let svc: BookingsService;

  beforeAll(async () => {
    ds = new DataSource({ type: 'postgres', url, entities: [Booking], synchronize: true, dropSchema: true });
    await ds.initialize();
    const repo = ds.getRepository(Booking);
    const base = {
      propertyId: null,
      travelerId: '00000000-0000-0000-0000-000000000001',
      baseAmountCents: 10000,
      serviceFeesCents: 0,
      totalCents: 10000,
      paymentStatus: 'succeeded',
    } as const;
    const rows: Partial<Booking>[] = [
      { status: 'awaiting_host', checkInDate: day(10), checkOutDate: day(12), hostResponseDeadline: new Date(Date.now() + 3600e3) },
      { status: 'confirmed', checkInDate: day(3), checkOutDate: day(5) },
      { status: 'confirmed', checkInDate: day(9), checkOutDate: day(11) },
      { status: 'confirmed', checkInDate: day(-1), checkOutDate: day(2) },
      { status: 'confirmed', checkInDate: day(0), checkOutDate: null, isDayUse: true },
      { status: 'completed', checkInDate: day(-9), checkOutDate: day(-7) },
      { status: 'confirmed', checkInDate: day(-3), checkOutDate: day(0) },
      { status: 'cancelled', checkInDate: day(4), checkOutDate: day(6), paymentStatus: 'refunded' },
      // Never shown: unpaid, or another host's.
      { status: 'confirmed', checkInDate: day(3), checkOutDate: day(5), paymentStatus: 'pending' },
      { status: 'confirmed', checkInDate: day(3), checkOutDate: day(5), hostId: OTHER },
    ];
    for (const r of rows) await repo.save(repo.create({ ...base, hostId: HOST, ...r } as Partial<Booking>));

    svc = Object.create(BookingsService.prototype) as BookingsService;
    Object.assign(svc, {
      bookingRepo: repo,
      resolveAccessibleHostIds: async (id: string) => [id],
    });
  });

  afterAll(() => ds?.destroy());


  it('sorts each booking into exactly one tab', async () => {
    const counts = await svc.getHostBookingViewCounts(HOST);
    expect(counts).toEqual({ requests: 1, upcoming: 2, current: 2, past: 2, cancelled: 1 });
  });

  it('pages a tab in the order the website shows it', async () => {
    const q = (svc as unknown as { hostBookingsViewQuery: (h: string[], v: string) => any }).hostBookingsViewQuery;
    const upcoming: Booking[] = await q.call(svc, [HOST], 'upcoming').skip(0).take(2).getMany();
    expect(upcoming.map((b) => b.checkInDate)).toEqual([day(3), day(9)]);
    for (const v of HOST_BOOKINGS_VIEWS) {
      await expect(q.call(svc, [HOST], v).skip(0).take(5).getManyAndCount()).resolves.toBeDefined();
    }
  });
});
