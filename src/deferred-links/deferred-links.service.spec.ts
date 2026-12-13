import { DeferredLinksService } from './deferred-links.service';
import { DEFERRED_LINK_PATH } from './dto/deferred-link.dto';

type Row = {
  id: string;
  ipHash: string;
  platform: string;
  path: string;
  claimedAt: Date | null;
  createdAt: Date;
};

function makeService() {
  const rows: Row[] = [];
  let n = 0;
  const repo = {
    rows,
    create: (r: Partial<Row>) => r,
    save: jest.fn((r: Row) => {
      rows.push({ ...r, id: `r${++n}`, createdAt: new Date(Date.now() + n) });
      return Promise.resolve(r);
    }),
    delete: jest.fn(() => Promise.resolve({})),
    findOne: jest.fn(
      async ({ where }: { where: { ipHash: string; platform: string } }) => {
        const hits = rows
          .filter(
            (r) =>
              r.ipHash === where.ipHash &&
              r.platform === where.platform &&
              !r.claimedAt,
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return Promise.resolve(hits[0] ?? null);
      },
    ),
    update: jest.fn(({ id }: { id: string }, patch: Partial<Row>) => {
      const r = rows.find((x) => x.id === id && !x.claimedAt);
      if (!r) return Promise.resolve({ affected: 0 });
      Object.assign(r, patch);
      return Promise.resolve({ affected: 1 });
    }),
  };
  const config = { get: () => 'test-secret' };
  return {
    service: new DeferredLinksService(repo as never, config as never),
    repo,
  };
}

describe('DeferredLinksService', () => {
  it('never stores the raw IP', async () => {
    const { service, repo } = makeService();
    await service.remember(
      '203.0.113.7',
      'ios',
      'farm/6f594785-cc1b-4281-990d-f8f3ada4f728',
    );
    expect(JSON.stringify(repo.rows)).not.toContain('203.0.113.7');
    expect(repo.rows[0].ipHash).toHaveLength(64);
  });

  it('gives the newest link to the same network and platform, once', async () => {
    const { service } = makeService();
    await service.remember('203.0.113.7', 'ios', 'listing/a');
    await service.remember('203.0.113.7', 'ios', 'farm/b');
    expect(await service.claim('203.0.113.7', 'android')).toBeNull();
    expect(await service.claim('198.51.100.1', 'ios')).toBeNull();
    expect(await service.claim('203.0.113.7', 'ios')).toBe('farm/b');
    expect(await service.claim('203.0.113.7', 'ios')).toBe('listing/a');
    expect(await service.claim('203.0.113.7', 'ios')).toBeNull();
  });

  it('accepts only listing and farm paths', () => {
    expect(
      DEFERRED_LINK_PATH.test('farm/6f594785-cc1b-4281-990d-f8f3ada4f728'),
    ).toBe(true);
    expect(
      DEFERRED_LINK_PATH.test('listing/6f594785-cc1b-4281-990d-f8f3ada4f728'),
    ).toBe(true);
    expect(
      DEFERRED_LINK_PATH.test(
        'host/booking/6f594785-cc1b-4281-990d-f8f3ada4f728',
      ),
    ).toBe(false);
    expect(DEFERRED_LINK_PATH.test('farm/../../x')).toBe(false);
  });
});
