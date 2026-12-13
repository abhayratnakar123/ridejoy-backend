export interface OverpassNode {
  lat: number;
  lon: number;
}

export interface OverpassWay {
  type: 'way';
  id: number;
  nodes: number[];
  geometry?: OverpassNode[];
  tags?: Record<string, string>;
}

/** Any element, as `out center tags` returns it (ways/relations carry a center). */
export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: OverpassNode;
  tags?: Record<string, string>;
}

export interface OverpassResponse<T = OverpassWay> {
  elements: T[];
}

const BASE = 'https://overpass-api.de/api/interpreter';

/**
 * Overpass refuses anonymous clients: Node's default fetch User-Agent gets
 * "406 Not Acceptable" (verified 2026-10-12). Its usage policy asks for an
 * identifying agent with a contact.
 */
const USER_AGENT = 'RideJoy/1.0 (+https://ridejoy.com; dev@ridejoy.com)';

/** Statuses that mean "busy, try later" rather than "your query is wrong". */
const RETRYABLE = new Set([429, 502, 503, 504]);
const MAX_ATTEMPTS = 4;

export class OverpassClient {
  // Throttle ourselves to 1 request per second to stay friendly with Overpass fair-use.
  private lastRequestAt = 0;
  private readonly minInterval = 1000;

  async query<T = OverpassWay>(overpassQL: string, timeoutMs = 200_000): Promise<OverpassResponse<T>> {
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const wait = Math.max(0, this.minInterval - (Date.now() - this.lastRequestAt));
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastRequestAt = Date.now();

      let res: Response;
      try {
        res = await fetch(BASE, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain', 'User-Agent': USER_AGENT },
          body: overpassQL,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        lastError = e instanceof Error ? e : new Error(String(e));
        await this.backoff(attempt);
        continue;
      }

      const text = await res.text();
      // Overpass reports server-side runtime errors (overload, dispatcher
      // trouble) as a 200 HTML page rather than an error status.
      const isJson = text.trimStart().startsWith('{');
      if (res.ok && isJson) return JSON.parse(text) as OverpassResponse<T>;

      lastError = new Error(`Overpass ${res.status}: ${text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 300)}`);
      if (!(RETRYABLE.has(res.status) || (res.ok && !isJson))) throw lastError;
      await this.backoff(attempt);
    }
    throw lastError ?? new Error('Overpass request failed');
  }

  private backoff(attempt: number) {
    // 15s, 30s, 45s: Overpass's busy periods pass in tens of seconds.
    return new Promise((r) => setTimeout(r, attempt * 15_000));
  }

  async fetchTrailsInBbox(
    south: number,
    west: number,
    north: number,
    east: number,
  ): Promise<OverpassWay[]> {
    const query = `
[out:json][timeout:60];
(
  way["highway"~"path|footway|track|bridleway"](${south},${west},${north},${east});
);
out geom tags;
`.trim();
    const res = await this.query<OverpassWay>(query);
    return res.elements.filter(
      (e) => e.type === 'way' && e.geometry && e.geometry.length >= 2,
    );
  }

  /**
   * Fairgrounds in one state ("WI"), one state per query so none can time out.
   *
   * US mappers rarely use the dedicated tags (Wisconsin, 2026-10: 2 with
   * leisure=fairground, 4 with landuse=fairground, 0 amenity=fairground,
   * 73 named "… Fairground(s)"), so the name is the main signal. Callers
   * filter out the barns, lots and roads that share the name.
   */
  async fetchFairgroundsInState(stateCode: string): Promise<OverpassElement[]> {
    const query = `
[out:json][timeout:180];
area["ISO3166-2"="US-${stateCode}"]->.s;
(
  nwr["leisure"="fairground"](area.s);
  nwr["landuse"="fairground"](area.s);
  nwr["name"~"[Ff]air ?[Gg]rounds?$"](area.s);
);
out center tags;
`.trim();
    const res = await this.query<OverpassElement>(query);
    return res.elements;
  }
}
