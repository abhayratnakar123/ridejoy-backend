import { Repository } from 'typeorm';
import { Badge } from './entities/badge.entity';
import { UserBadge } from './entities/user-badge.entity';
import { Review } from '../reviews/entities/review.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { PushService } from '../services/push/push.service';
import { BadgesService } from './badges.service';

/**
 * Covers the `audience` scoping added for the traveler/host profile switch.
 * Everything here is mock-backed — the assertions are about which badges reach
 * the caller, not about SQL.
 */
describe('BadgesService.listForUser — audience filter', () => {
  const USER_ID = '00000000-0000-0000-0000-0000000000a1';

  // A catalog spanning all three audience values, none of them earned.
  const CATALOG: Partial<Badge>[] = [
    {
      id: 'b1',
      code: 'trail_seeker',
      name: 'Trail Seeker',
      audience: 'traveler',
    },
    { id: 'b2', code: 'super_host', name: 'Super Host', audience: 'host' },
    { id: 'b3', code: 'founder', name: 'Founder', audience: 'both' },
  ];

  let badges: jest.Mocked<Partial<Repository<Badge>>>;
  let userBadges: jest.Mocked<Partial<Repository<UserBadge>>>;
  let users: Partial<Repository<User>>;
  let service: BadgesService;
  let roleNames: string[];

  /** `In(...)` keeps its operands on `_value`; that is what the fake reads. */
  type FindArgs = {
    where: { isActive: boolean; audience?: { _value?: string[] } };
  };

  /** Only the badges the fake repo was actually asked for, honouring `where.audience`. */
  const findMock = jest.fn<Promise<Partial<Badge>[]>, [FindArgs]>();

  beforeEach(() => {
    roleNames = ['traveler', 'host'];

    // Reset, not just re-stub: the mock is describe-scoped, so without this the
    // call log carries over and `calls[0]` would point at the previous test.
    findMock.mockReset();
    findMock.mockImplementation((opts: FindArgs) => {
      const allowed = opts?.where?.audience?._value;
      return Promise.resolve(
        allowed
          ? CATALOG.filter((b) => allowed.includes(b.audience as string))
          : CATALOG,
      );
    });

    badges = { find: findMock as unknown as Repository<Badge>['find'] };
    userBadges = { find: jest.fn().mockResolvedValue([]) };
    users = {
      createQueryBuilder: jest.fn(() => ({
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        getRawMany: jest.fn(() =>
          Promise.resolve(roleNames.map((name) => ({ name }))),
        ),
      })) as unknown as Repository<User>['createQueryBuilder'],
    };

    service = new BadgesService(
      badges as Repository<Badge>,
      userBadges as Repository<UserBadge>,
      {} as Repository<Review>,
      {} as Repository<Booking>,
      {} as Repository<Property>,
      users as Repository<User>,
      {} as PushService,
    );
  });

  it('returns every audience when no filter is passed', async () => {
    const res = await service.listForUser(USER_ID);

    expect(res.map((b) => b.code)).toEqual([
      'trail_seeker',
      'super_host',
      'founder',
    ]);
  });

  it('returns host + both when scoped to host', async () => {
    const res = await service.listForUser(USER_ID, { audience: 'host' });

    expect(res.map((b) => b.code)).toEqual(['super_host', 'founder']);
    expect(res.map((b) => b.code)).not.toContain('trail_seeker');
  });

  it('returns traveler + both when scoped to traveler', async () => {
    const res = await service.listForUser(USER_ID, { audience: 'traveler' });

    expect(res.map((b) => b.code)).toEqual(['trail_seeker', 'founder']);
    expect(res.map((b) => b.code)).not.toContain('super_host');
  });

  it('pushes the filter into the query rather than filtering in memory', async () => {
    await service.listForUser(USER_ID, { audience: 'host' });

    const where = findMock.mock.calls[0][0].where;
    expect(where.isActive).toBe(true);
    expect(where.audience?._value).toEqual(['host', 'both']);
  });

  it('omits the audience clause entirely when unfiltered', async () => {
    await service.listForUser(USER_ID);

    expect(findMock.mock.calls[0][0].where).not.toHaveProperty('audience');
  });

  it('still hides the other profile’s unearned badges for a single-role user', async () => {
    // A pure traveler asking for host badges gets nothing but `both` — the
    // pre-existing role filter applies on top of the audience filter.
    roleNames = ['traveler'];

    const res = await service.listForUser(USER_ID, { audience: 'host' });

    expect(res.map((b) => b.code)).toEqual(['founder']);
  });
});
