import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Logger } from '@nestjs/common';
import { US_STATE_NAMES } from '../../parks/us-states';

/**
 * Our own copy of US town names (GeoNames, data/us-places.tsv.gz), so reading
 * "York", "Ocala, FL" or "St. Louis" never depends on an outside service and
 * an ambiguous name can be settled by population and distance.
 */

export interface UsPlace {
  name: string;
  state: string;
  latitude: number;
  longitude: number;
  population: number;
}

const logger = new Logger('UsPlaces');
let byName: Map<string, UsPlace[]> | null = null;

/** "St. Louis" → "saint louis", "Ft Worth" → "fort worth", "Mt. Airy" → "mount airy". */
export function normalizePlaceName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\./g, '')
    .replace(/^st\s+/, 'saint ')
    .replace(/^ste\s+/, 'sainte ')
    .replace(/^ft\s+/, 'fort ')
    .replace(/^mt\s+/, 'mount ')
    .replace(/[^a-z0-9' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function load(): Map<string, UsPlace[]> {
  if (byName) return byName;
  byName = new Map();
  try {
    const file = join(process.cwd(), 'data', 'us-places.tsv.gz');
    const text = gunzipSync(readFileSync(file)).toString('utf8');
    for (const line of text.split('\n')) {
      if (!line) continue;
      const [name, state, lat, lng, pop] = line.split('\t');
      const p: UsPlace = {
        name,
        state,
        latitude: Number(lat),
        longitude: Number(lng),
        population: Number(pop) || 0,
      };
      const key = normalizePlaceName(name);
      const list = byName.get(key);
      if (list) list.push(p);
      else byName.set(key, [p]);
    }
    // People say "New York, NY" for the city GeoNames calls New York City.
    const nyc = byName.get('new york city');
    if (nyc)
      byName.set('new york', [...(byName.get('new york') ?? []), ...nyc]);
    logger.log(`Loaded ${byName.size} US place names`);
  } catch (e) {
    logger.warn(`US places not loaded: ${(e as Error).message}`);
  }
  return byName;
}

let stateCenters: Map<string, { latitude: number; longitude: number }> | null =
  null;

/**
 * A bare state name ("Kansas", "the state of Tennessee") → the middle of that
 * state, so it never turns into a small town of the same name (Kansas, OK).
 * "New York" and "Washington" are left to the town lookup: alone, people
 * usually mean the city.
 */
export function findUsState(
  text: string,
): { code: string; name: string; latitude: number; longitude: number } | null {
  const t = normalizePlaceName(text)
    .replace(/^(the )?state of /, '')
    .replace(/ state$/, '');
  const code = STATE_BY_NAME[t];
  if (!code || code === 'NY' || code === 'WA' || code === 'DC') return null;
  if (!stateCenters) {
    const sums = new Map<string, { lat: number; lng: number; n: number }>();
    for (const list of load().values())
      for (const p of list) {
        const x = sums.get(p.state) ?? { lat: 0, lng: 0, n: 0 };
        x.lat += p.latitude;
        x.lng += p.longitude;
        x.n += 1;
        sums.set(p.state, x);
      }
    stateCenters = new Map(
      [...sums].map(([st, x]) => [
        st,
        { latitude: x.lat / x.n, longitude: x.lng / x.n },
      ]),
    );
  }
  const c = stateCenters.get(code);
  return c ? { code, name: US_STATE_NAMES[code], ...c } : null;
}

const STATE_BY_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATE_NAMES).map(([c, n]) => [n.toLowerCase(), c]),
);

/** "York, PA" / "York PA" / "York, Pennsylvania" / "York" → name + state. */
export function splitPlace(text: string): {
  name: string;
  state: string | null;
} {
  const t = text.trim().replace(/,?\s*(usa|us|united states)$/i, '');
  const comma = t.split(',').map((x) => x.trim());
  if (comma.length >= 2) {
    const last = comma[comma.length - 1];
    const code =
      last.length === 2
        ? last.toUpperCase()
        : STATE_BY_NAME[last.toLowerCase()];
    if (code && US_STATE_NAMES[code])
      return { name: comma.slice(0, -1).join(' '), state: code };
  }
  const words = t.split(/\s+/);
  if (words.length >= 2) {
    const last = words[words.length - 1];
    if (/^[A-Za-z]{2}$/.test(last) && US_STATE_NAMES[last.toUpperCase()])
      return { name: words.slice(0, -1).join(' '), state: last.toUpperCase() };
    for (const n of [2, 1]) {
      if (words.length <= n) continue;
      const tail = words.slice(-n).join(' ').toLowerCase();
      if (STATE_BY_NAME[tail])
        return {
          name: words.slice(0, -n).join(' '),
          state: STATE_BY_NAME[tail],
        };
    }
  }
  return { name: t, state: null };
}

function miles(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * r) / 2) ** 2 +
    Math.cos(a.latitude * r) *
      Math.cos(b.latitude * r) *
      Math.sin(((b.longitude - a.longitude) * r) / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(h));
}

/**
 * The US town the rider most likely means. With a state, the biggest town of
 * that name there. Without one: a town of that name close to the rider wins
 * (York for someone in York, PA), otherwise the biggest (Phoenix, AZ).
 */
export function findUsPlace(
  text: string,
  near?: { latitude: number; longitude: number } | null,
): UsPlace | null {
  const { name, state } = splitPlace(text);
  const list = load().get(normalizePlaceName(name));
  if (!list || list.length === 0) return null;
  const pool = state ? list.filter((p) => p.state === state) : list;
  if (pool.length === 0) return null;
  const biggest = [...pool].sort((a, b) => b.population - a.population)[0];
  if (!state && near) {
    const close = pool
      .map((p) => ({ p, d: miles(near, p) }))
      .filter((x) => x.d <= 40 || (x.d <= 120 && x.p.population >= 20000))
      .sort((a, b) => a.d - b.d)[0];
    // A big city of that name beats a small place nearby unless the small
    // one is right next door (Phoenix, AZ over the hamlet in Maryland).
    if (
      close &&
      !(biggest.population >= 100000 && close.d > 10 && close.p !== biggest)
    )
      return close.p;
  }
  return biggest;
}
