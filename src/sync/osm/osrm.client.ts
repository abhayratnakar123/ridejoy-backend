export interface OsrmRouteResponse {
  code: 'Ok' | string;
  routes?: Array<{
    geometry: { type: 'LineString'; coordinates: [number, number][] };
    distance: number; // meters
    duration: number; // seconds
  }>;
  message?: string;
}

const BASE = 'https://router.project-osrm.org';

export class OsrmClient {
  private lastRequestAt = 0;
  private readonly minInterval = 1000;

  async route(
    coords: Array<{ lat: number; lng: number }>,
  ): Promise<OsrmRouteResponse> {
    if (coords.length < 2)
      throw new Error('OSRM route requires at least 2 coordinates');
    const now = Date.now();
    const wait = Math.max(0, this.minInterval - (now - this.lastRequestAt));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestAt = Date.now();
    const path = coords.map((c) => `${c.lng},${c.lat}`).join(';');
    const url = `${BASE}/route/v1/driving/${path}?overview=full&geometries=geojson&alternatives=false&steps=false`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`OSRM ${res.status}: ${await res.text()}`);
    return (await res.json()) as OsrmRouteResponse;
  }
}
