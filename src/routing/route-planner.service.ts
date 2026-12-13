import { BadRequestException, Injectable } from '@nestjs/common';
import { OsrmClient } from '../sync/osm/osrm.client';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PlannedRoute {
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  distanceMeters: number;
  durationSeconds: number;
}

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 200;

/**
 * Driving routes for every "along the route" search.
 *
 * Parks (`POST /parks/route`), fairgrounds (`POST /fairgrounds/route`) and
 * listings (`POST /traveler/listings/route`) are separate endpoints that
 * clients call in parallel for the same trip.
 * Routed independently, each search would hit OSRM once per endpoint — and the public
 * OSRM server allows one request per second. Routes are cached by their
 * coordinates, and the in-flight promise itself is what gets cached, so two
 * concurrent callers share a single OSRM request rather than racing.
 *
 * The cache is per process: with several backend instances a trip can still
 * be routed once per instance, which is harmless.
 */
@Injectable()
export class RoutePlannerService {
  private readonly cache = new Map<
    string,
    { expiresAt: number; route: Promise<PlannedRoute> }
  >();

  constructor(private readonly osrm: OsrmClient) {}

  plan(coords: LatLng[]): Promise<PlannedRoute> {
    const now = Date.now();
    const key = coords
      .map((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`)
      .join(';');

    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > now) return hit.route;

    const route = this.fetchRoute(coords);
    this.cache.set(key, { expiresAt: now + TTL_MS, route });
    // A failed lookup must not be served to the next caller for ten minutes.
    route.catch(() => {
      if (this.cache.get(key)?.route === route) this.cache.delete(key);
    });
    this.evict(now);
    return route;
  }

  private async fetchRoute(coords: LatLng[]): Promise<PlannedRoute> {
    const r = await this.osrm.route(coords);
    if (r.code !== 'Ok' || !r.routes?.length) {
      throw new BadRequestException(
        `OSRM could not route: ${r.message ?? r.code}`,
      );
    }
    const { geometry, distance, duration } = r.routes[0];
    return { geometry, distanceMeters: distance, durationSeconds: duration };
  }

  private evict(now: number): void {
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
    // Map iterates in insertion order, so this drops the oldest entries first.
    for (const key of this.cache.keys()) {
      if (this.cache.size <= MAX_ENTRIES) break;
      this.cache.delete(key);
    }
  }
}
