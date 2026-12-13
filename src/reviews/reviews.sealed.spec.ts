import { ReviewsService } from './reviews.service';
import { Review } from './entities/review.entity';

/** Double-blind reviews: hidden until both sides sign, then revealed together. */
describe('ReviewsService sealed reviews', () => {
  let store: Review[];
  let service: ReviewsService;
  let push: { sendToUser: jest.Mock };

  const booking = {
    id: 'b1',
    travelerId: 'traveler',
    propertyId: 'p1',
    status: 'completed',
  };
  const property = { id: 'p1', ownerId: 'host', title: 'Juniper Ranch' };

  beforeEach(() => {
    store = [];
    let n = 0;
    const reviews = {
      findOne: jest.fn(({ where }: { where: Partial<Review> }) =>
        Promise.resolve(
          store.find((r) =>
            Object.entries(where).every(([k, v]) =>
              v !== null && typeof v === 'object'
                ? (r as unknown as Record<string, unknown>)[k] == null
                : (r as unknown as Record<string, unknown>)[k] === v,
            ),
          ) ?? null,
        ),
      ),
      create: jest.fn((x: Partial<Review>) => ({ ...x }) as Review),
      save: jest.fn((r: Review) => {
        if (!r.id) {
          r.id = `r${++n}`;
          r.createdAt = new Date();
          store.push(r);
        }
        return Promise.resolve(r);
      }),
      createQueryBuilder: jest.fn(() => {
        const qb = {
          select: () => qb,
          addSelect: () => qb,
          where: () => qb,
          andWhere: () => qb,
          getRawOne: () => Promise.resolve({ yes: '0', no: '0' }),
        };
        return qb;
      }),
    };
    const repo = (row: unknown) => ({
      findOne: jest.fn(() => Promise.resolve(row)),
      query: jest.fn(() => Promise.resolve([])),
    });
    push = { sendToUser: jest.fn(() => Promise.resolve(1)) };
    service = new ReviewsService(
      reviews as never,
      repo(booking) as never,
      repo(property) as never,
      repo({ id: 'u', firstName: 'Kitty', preferredName: null }) as never,
      { evaluateForUser: jest.fn(() => Promise.resolve()) } as never,
      { identity: jest.fn(() => Promise.resolve({ woman: false })) } as never,
      push as never,
      repo(null) as never,
    );
  });

  it('keeps the first review sealed and nudges the other side', async () => {
    const res = await service.create('traveler', {
      propertyId: 'p1',
      bookingId: 'b1',
      rating: 5,
    } as never);
    expect(res.sealed).toBe(true);
    expect(store[0].status).toBe('sealed');
    expect(push.sendToUser).toHaveBeenCalledWith(
      'host',
      expect.objectContaining({ title: 'Kitty signed your guest book 💖' }),
    );
  });

  it('reveals both reviews once the second side signs', async () => {
    await service.create('traveler', {
      propertyId: 'p1',
      bookingId: 'b1',
      rating: 5,
    } as never);
    const res = await service.createForTraveler('host', {
      bookingId: 'b1',
      rating: 4,
    } as never);
    expect(res.sealed).toBe(false);
    expect(store.map((r) => r.status)).toEqual(['published', 'published']);
    expect(store.every((r) => r.publishedAt instanceof Date)).toBe(true);
  });

  it('nudges the unsigned side on days 3, 7 and 12 with matching copy', async () => {
    const q = jest.fn(() =>
      Promise.resolve([
        {
          booking_id: 'b1',
          recipient_id: 'host',
          is_guest_book: true,
          days: 12,
          author_first: 'Mars',
          listing_title: 'Juniper Ranch',
        },
      ]),
    );
    (service as unknown as { reviews: { query: jest.Mock } }).reviews.query = q;
    const n = await service.nudgeSealed(new Date('2026-12-11T13:30:00Z'));
    expect(n).toBe(1);
    expect(q.mock.calls[0][1]).toEqual(['2026-12-11']);
    expect(push.sendToUser).toHaveBeenCalledWith(
      'host',
      expect.objectContaining({
        title: "Mars's note opens in 2 days",
        body: 'Sign their travel journal today so your notes open together 💖',
      }),
    );
  });
});
