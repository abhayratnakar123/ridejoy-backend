import { Logger } from '@nestjs/common';
import { Repository } from 'typeorm';
import {
  APP_VERSION_CACHE_MS,
  AppVersionService,
  compareVersions,
} from './app-version.service';
import { AppVersion } from './entities/app-version.entity';

/**
 * The service is a thin read over one table plus a cache, so the repository is
 * mocked and the assertions focus on the two things that can actually hurt: the
 * force-update verdict, and what happens when the database is unavailable.
 */
describe('AppVersionService', () => {
  let find: jest.Mock;
  let service: AppVersionService;
  let nowMs: number;

  const row = (over: Partial<AppVersion> = {}): AppVersion =>
    ({
      platform: 'android',
      latestVersion: '1.4.0',
      updateRequired: false,
      storeUrl: 'https://play.google.com/store/apps/details?id=com.ridejoy.app',
      releaseNotes: 'Bug fixes',
      updatedAt: new Date(),
      ...over,
    }) as AppVersion;

  const rows = () => [
    row(),
    row({
      platform: 'ios',
      latestVersion: '1.3.0',
      storeUrl: null,
      releaseNotes: null,
    }),
  ];

  // Store lookups are covered in their own spec; here the stores can't be
  // read, so the saved numbers are served unchanged.
  let live: { ios: string | null; android: string | null } = {
    ios: null,
    android: null,
  };
  function build() {
    return new AppVersionService(
      { find } as unknown as Repository<AppVersion>,
      { live: () => Promise.resolve(live) } as never,
    );
  }

  /** Pushes the clock past the cache window so the next read re-queries. */
  const expireCache = () => {
    nowMs += APP_VERSION_CACHE_MS + 1;
  };

  beforeEach(() => {
    nowMs = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    find = jest.fn().mockResolvedValue(rows());
    service = build();
  });

  afterEach(() => jest.restoreAllMocks());

  it('returns both platforms from the database', async () => {
    const result = await service.getVersions();

    expect(result.android.latestVersion).toBe('1.4.0');
    expect(result.android.updateRequired).toBe(false);
    expect(result.ios.latestVersion).toBe('1.3.0');
    // No platform/currentVersion sent — the client compares for itself.
    expect(result.client).toBeNull();
  });

  it('flags an available update for an out-of-date client', async () => {
    const { client } = await service.getVersions('android', '1.1.9');

    expect(client).toEqual({
      platform: 'android',
      currentVersion: '1.1.9',
      updateAvailable: true,
      updateRequired: false,
    });
  });

  it('reports nothing to do on the latest version', async () => {
    const { client } = await service.getVersions('android', '1.4.0');

    expect(client?.updateAvailable).toBe(false);
    expect(client?.updateRequired).toBe(false);
  });

  // updateRequired is a pure kill switch — it ignores the caller's version.
  it('forces an update even for a client already on the latest version', async () => {
    find.mockResolvedValue([row({ updateRequired: true }), rows()[1]]);

    const { client } = await build().getVersions('android', '1.4.0');

    expect(client?.updateRequired).toBe(true);
    expect(client?.updateAvailable).toBe(false);
  });

  it('forces an update for an out-of-date client when the switch is on', async () => {
    find.mockResolvedValue([row({ updateRequired: true }), rows()[1]]);

    const { client } = await build().getVersions('android', '1.0.0');

    expect(client?.updateRequired).toBe(true);
    expect(client?.updateAvailable).toBe(true);
  });

  it('scopes the kill switch to one platform', async () => {
    find.mockResolvedValue([row({ updateRequired: true }), rows()[1]]);
    const fresh = build();

    expect(
      (await fresh.getVersions('android', '1.4.0')).client?.updateRequired,
    ).toBe(true);
    expect(
      (await fresh.getVersions('ios', '1.3.0')).client?.updateRequired,
    ).toBe(false);
  });

  it('falls back for a platform with no row', async () => {
    find.mockResolvedValue([rows()[1]]); // ios only

    const { android } = await build().getVersions();

    expect(android.latestVersion).toBe('0.0.0');
    expect(android.updateRequired).toBe(false);
    expect(android.storeUrl).toBeNull();
  });

  describe('caching', () => {
    it('serves repeat calls without re-querying', async () => {
      await service.getVersions();
      await service.getVersions();

      expect(find).toHaveBeenCalledTimes(1);
    });

    it('picks up an ops change once the window passes, with no restart', async () => {
      expect((await service.getVersions()).android.latestVersion).toBe('1.4.0');

      find.mockResolvedValue([row({ latestVersion: '2.0.0' }), rows()[1]]);
      expireCache();

      expect((await service.getVersions()).android.latestVersion).toBe('2.0.0');
    });
  });

  // A database problem must not lock every user out of the app.
  describe('failing open', () => {
    it('never forces an update when the database is unreachable', async () => {
      find.mockRejectedValue(new Error('connection refused'));

      const result = await build().getVersions('android', '0.0.1');

      expect(result.android.updateRequired).toBe(false);
      expect(result.client?.updateRequired).toBe(false);
    });

    it('keeps serving the last good config once reads start failing', async () => {
      expect((await service.getVersions()).android.latestVersion).toBe('1.4.0');

      find.mockRejectedValue(new Error('connection refused'));
      expireCache();

      expect((await service.getVersions()).android.latestVersion).toBe('1.4.0');
    });

    it('logs a repeated failure once rather than per request', async () => {
      const error = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      find.mockRejectedValue(new Error('connection refused'));
      const failing = build();

      await failing.getVersions();
      expireCache();
      await failing.getVersions();

      expect(error).toHaveBeenCalledTimes(1);
    });
  });
  describe('with the live store versions', () => {
    afterEach(() => {
      live = { ios: null, android: null };
    });

    it('tells the apps what is actually live in each store', async () => {
      live = { ios: '1.0.7', android: '1.1.1' };
      const r = await build().getVersions();
      expect(r.ios.latestVersion).toBe('1.0.7');
      expect(r.android.latestVersion).toBe('1.1.1');
    });

    it('never requires a version the store does not have yet', async () => {
      // Saved: iOS 1.3.0 must-have; the App Store still has 1.2.0.
      find.mockResolvedValue([
        row({ platform: 'ios', latestVersion: '1.3.0', updateRequired: true }),
      ]);
      live = { ios: '1.2.0', android: null };
      const r = await build().getVersions();
      expect(r.ios).toMatchObject({
        latestVersion: '1.2.0',
        updateRequired: false,
      });
    });

    it('requires the update once the must-have version is live', async () => {
      find.mockResolvedValue([
        row({ platform: 'ios', latestVersion: '1.3.0', updateRequired: true }),
      ]);
      live = { ios: '1.3.0', android: null };
      const r = await build().getVersions();
      expect(r.ios).toMatchObject({
        latestVersion: '1.3.0',
        updateRequired: true,
      });
    });
  });
});

describe('compareVersions', () => {
  it.each([
    ['1.2.0', '1.2.0', 0],
    ['1.2', '1.2.0', 0],
    ['1.2.0', '1.10.0', -1],
    ['1.10.0', '1.2.0', 1],
    ['2.0.0', '1.99.99', 1],
    ['1.2.0-beta.1', '1.2.0', 0],
    ['1.2.0+45', '1.2.0', 0],
    ['1.2.x', '1.2.0', 0],
  ])('compares %s to %s as %i', (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
  });
});
