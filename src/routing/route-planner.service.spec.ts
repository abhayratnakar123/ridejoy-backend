import { BadRequestException } from '@nestjs/common';
import type { OsrmClient, OsrmRouteResponse } from '../sync/osm/osrm.client';
import { RoutePlannerService } from './route-planner.service';

const DENVER = { lat: 39.7392, lng: -104.9903 };
const SLC = { lat: 40.7608, lng: -111.891 };
const MOAB = { lat: 38.5733, lng: -109.5498 };

const OK: OsrmRouteResponse = {
  code: 'Ok',
  routes: [
    {
      geometry: {
        type: 'LineString',
        coordinates: [
          [-104.99, 39.74],
          [-111.89, 40.76],
        ],
      },
      distance: 836_000,
      duration: 28_800,
    },
  ],
};

function setup(impl: () => Promise<OsrmRouteResponse>) {
  const route = jest.fn(impl);
  const planner = new RoutePlannerService({ route } as unknown as OsrmClient);
  return { route, planner };
}

describe('RoutePlannerService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns the OSRM geometry with distance in metres and duration in seconds', async () => {
    const { planner } = setup(() => Promise.resolve(OK));
    await expect(planner.plan([DENVER, SLC])).resolves.toEqual({
      geometry: OK.routes![0].geometry,
      distanceMeters: 836_000,
      durationSeconds: 28_800,
    });
  });

  it('shares one OSRM request between concurrent callers for the same trip', async () => {
    const { route, planner } = setup(() => Promise.resolve(OK));
    const [parks, listings] = await Promise.all([
      planner.plan([DENVER, SLC]),
      planner.plan([DENVER, SLC]),
    ]);
    expect(route).toHaveBeenCalledTimes(1);
    expect(listings).toBe(parks);
  });

  it('serves a repeat trip from cache but routes a different trip', async () => {
    const { route, planner } = setup(() => Promise.resolve(OK));
    await planner.plan([DENVER, SLC]);
    await planner.plan([DENVER, SLC]);
    await planner.plan([DENVER, MOAB, SLC]);
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('routes again once the cached entry has expired', async () => {
    const { route, planner } = setup(() => Promise.resolve(OK));
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await planner.plan([DENVER, SLC]);
    now.mockReturnValue(1_000_000 + 11 * 60 * 1000);
    await planner.plan([DENVER, SLC]);
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed lookup', async () => {
    let calls = 0;
    const { route, planner } = setup(() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('OSRM 503: busy'))
        : Promise.resolve(OK);
    });
    await expect(planner.plan([DENVER, SLC])).rejects.toThrow('OSRM 503');
    await expect(planner.plan([DENVER, SLC])).resolves.toMatchObject({
      distanceMeters: 836_000,
    });
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('turns a non-Ok OSRM response into a 400', async () => {
    const { planner } = setup(() =>
      Promise.resolve({
        code: 'NoRoute',
        message: 'Impossible route between points',
      }),
    );
    await expect(planner.plan([DENVER, SLC])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
