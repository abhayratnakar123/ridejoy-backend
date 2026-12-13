import { Logger } from '@nestjs/common';
import { US_STATE_NAMES } from '../../parks/us-states';
import { findUsPlace, findUsState, splitPlace } from './us-places';

/**
 * When a typed search matches no listing by name, what a rider most likely
 * meant: a misspelt state ("Virgina"), or a place to search around
 * ("Wickenburg", "Hagerstown"). Text search only ever matched a listing's
 * title or town, so any town without a listing in it came back empty.
 */

const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** "virgina" → VA, "pensylvania" → PA. Exact names are handled by the normal search. */
export function misspeltStateCode(text: string): string | null {
  const q = squash(text);
  if (q.length < 5) return null;
  let best: { code: string; d: number } | null = null;
  for (const [code, name] of Object.entries(US_STATE_NAMES)) {
    const n = squash(name);
    const d = editDistance(q, n);
    const allowed = n.length >= 8 ? 2 : 1;
    if (d > 0 && d <= allowed && (!best || d < best.d)) best = { code, d };
  }
  return best?.code ?? null;
}

export interface GeocodedPlace {
  latitude: number;
  longitude: number;
  label: string;
}

const PLACE_KEYS = new Set(['place', 'boundary']);
const cache = new Map<string, { at: number; value: GeocodedPlace | null }>();
const CACHE_MS = 24 * 60 * 60 * 1000;
const logger = new Logger('SearchFallback');

/** Where the rider is (or lives), to settle "York" between York, PA and York, NE. */
export interface PlaceBias {
  latitude: number;
  longitude: number;
}

/** A bare town name, with no state or country after it ("York", not "York, NE"). */
export function isBareName(text: string): boolean {
  const t = text.trim();
  if (t.includes(',')) return false;
  const words = t.split(/\s+/);
  if (words.length < 2) return true;
  const last = words[words.length - 1];
  if (/^[A-Z]{2}$/.test(last) && US_STATE_NAMES[last]) return false;
  const tail2 = words.slice(-2).join(' ').toLowerCase();
  const names = Object.values(US_STATE_NAMES).map((n) => n.toLowerCase());
  return !names.includes(last.toLowerCase()) && !names.includes(tail2);
}

export function milesBetween(a: PlaceBias, b: PlaceBias): number {
  const r = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * r;
  const dLng = (b.longitude - a.longitude) * r;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * r) *
      Math.cos(b.latitude * r) *
      Math.sin(dLng / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(h));
}

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, string | undefined>;
};

async function photon(
  text: string,
  lat: number,
  lon: number,
): Promise<PhotonFeature[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(text.trim())}&limit=10&lang=en&lat=${lat}&lon=${lon}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'RideJoy/1.0 (info@ridejoy.com)' },
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) throw new Error(`photon ${res.status}`);
  const body = (await res.json()) as { features?: PhotonFeature[] };
  return (body.features ?? []).filter(
    (x) =>
      PLACE_KEYS.has(String(x.properties?.osm_key)) &&
      Number.isFinite(x.geometry?.coordinates?.[0]) &&
      Number.isFinite(x.geometry?.coordinates?.[1]),
  );
}

const TIER: Record<string, number> = { city: 3, town: 2, village: 1 };

/**
 * Of the towns that share the typed name, the one a rider standing at `near`
 * most likely means: a town close by (York, PA for someone in York), unless it
 * is a tiny place and a real city of that name exists (Phoenix, AZ, not the
 * hamlet in Maryland). Exported for tests.
 */
export function pickNearest(
  candidates: PhotonFeature[],
  near: PlaceBias,
): PhotonFeature | null {
  const scored = candidates.map((f) => {
    const [lng, lat] = f.geometry!.coordinates!;
    return {
      f,
      tier: TIER[String(f.properties?.osm_value)] ?? 0,
      miles: milesBetween(near, { latitude: lat, longitude: lng }),
    };
  });
  const local = scored
    .filter(
      (x) =>
        x.miles <= 15 ||
        (x.miles <= 40 && x.tier >= 2) ||
        (x.miles <= 100 && x.tier >= 3),
    )
    .sort((x, y) => x.miles - y.miles);
  if (local.length) return local[0].f;
  const best = scored.sort((x, y) => y.tier - x.tier || x.miles - y.miles)[0];
  return best?.f ?? null;
}

/**
 * Free OpenStreetMap geocoding (Photon, the same service the /plan page uses).
 * Biased toward the US, where most listings are. Never throws: a slow or
 * failed lookup just means no fallback.
 */
const BIG_PLACES = new Set([
  'country',
  'state',
  'region',
  'province',
  'city',
  'island',
  'archipelago',
]);

function abroadOk(f: PhotonFeature, text: string): boolean {
  const country = String(f.properties?.country ?? '').toLowerCase();
  if (country && text.toLowerCase().includes(country)) return true;
  return (
    BIG_PLACES.has(String(f.properties?.osm_value ?? '')) ||
    String(f.properties?.type ?? '') === 'country' ||
    String(f.properties?.type ?? '') === 'state'
  );
}

export async function geocodePlace(
  text: string,
  bias?: PlaceBias | null,
): Promise<GeocodedPlace | null> {
  const near =
    bias && Number.isFinite(bias.latitude) && Number.isFinite(bias.longitude)
      ? bias
      : null;
  const bare = isBareName(text);
  const key = `${text.trim().toLowerCase()}|${
    near && bare
      ? `${near.latitude.toFixed(0)},${near.longitude.toFixed(0)}`
      : ''
  }`;
  if (key.split('|')[0].length < 4) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  // "Kansas" is the state, not Kansas, OK.
  const state = findUsState(text);
  if (state) {
    const value = {
      latitude: state.latitude,
      longitude: state.longitude,
      label: state.name,
    };
    cache.set(key, { at: Date.now(), value });
    return value;
  }

  // Our own list of US towns first: fast, never rate-limited. A tiny town of
  // that name ("Ireland, IN") only counts when nothing bigger turns up.
  const us = findUsPlace(text, near);
  if (us) {
    const typedState = splitPlace(text).state !== null;
    const closeBy =
      !!near &&
      milesBetween(near, { latitude: us.latitude, longitude: us.longitude }) <=
        40;
    if (typedState || closeBy || us.population >= 1000) {
      const value = {
        latitude: us.latitude,
        longitude: us.longitude,
        label: `${us.name}, ${us.state}`,
      };
      cache.set(key, { at: Date.now(), value });
      return value;
    }
  }

  let value: GeocodedPlace | null = null;
  let failed = false;
  try {
    // Centered on the middle of the US, so a typed state ("York, NE") wins.
    const wide = await photon(text, 39.5, -98.35);
    let f: PhotonFeature | undefined = wide[0];
    if (near && bare) {
      // A bare "York": also look around the rider, then choose among the
      // places that carry exactly that name.
      const close = await photon(text, near.latitude, near.longitude).catch(
        () => [] as PhotonFeature[],
      );
      const name = text.trim().toLowerCase();
      const seen = new Set<string>();
      const same = [...close, ...wide].filter((x) => {
        if (String(x.properties?.name ?? '').toLowerCase() !== name)
          return false;
        const id = `${x.properties?.osm_type}${x.properties?.osm_id}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      f = pickNearest(same, near) ?? f;
    }
    // Outside the US only when the rider clearly meant it: they named the
    // country, or it's a country, region or real city ("Tuscany", "Dublin").
    // "America" must not become a village in the Netherlands.
    if (f && f.properties?.countrycode !== 'US' && !abroadOk(f, text)) {
      f = wide.find((x) => x.properties?.countrycode === 'US');
    }
    const c = f?.geometry?.coordinates;
    if (f && c) {
      const p = f.properties ?? {};
      value = {
        longitude: c[0],
        latitude: c[1],
        label: [p.name, p.state, p.countrycode === 'US' ? undefined : p.country]
          .filter(Boolean)
          .join(', '),
      };
    }
  } catch (e) {
    failed = true;
    logger.warn(`geocode failed for "${text}": ${(e as Error).message}`);
  }
  if (!value && us)
    value = {
      latitude: us.latitude,
      longitude: us.longitude,
      label: `${us.name}, ${us.state}`,
    };
  if (cache.size > 2000) cache.clear();
  // A timeout or outage is not "no such place": don't remember it for a day.
  if (!failed) cache.set(key, { at: Date.now(), value });
  return value;
}

/** How far around a typed place to look: about 100 miles, a comfortable day's haul. */
export const FALLBACK_RADIUS_KM = 160;

const STATE_CODES: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATE_NAMES).map(([code, name]) => [
    name.toLowerCase(),
    code,
  ]),
);
const reverseCache = new Map<string, { at: number; value: string | null }>();

/**
 * "Salina, KS" for a point on a route, so a night stop reads like a place.
 * Same free service as geocodePlace; never throws, null when unknown.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
): Promise<string | null> {
  const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  const hit = reverseCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value: string | null = null;
  try {
    const url = `https://photon.komoot.io/reverse?lat=${latitude}&lon=${longitude}&limit=1&lang=en`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'RideJoy/1.0 (info@ridejoy.com)' },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const body = (await res.json()) as {
        features?: Array<{ properties?: Record<string, string | undefined> }>;
      };
      const p = body.features?.[0]?.properties;
      if (p) {
        const town = p.city ?? p.town ?? p.village ?? p.county ?? p.name;
        const state = p.state
          ? (STATE_CODES[p.state.toLowerCase()] ?? p.state)
          : undefined;
        value = [town, state].filter(Boolean).join(', ') || null;
      }
    }
  } catch (e) {
    logger.warn(`reverse geocode failed for ${key}: ${(e as Error).message}`);
  }
  if (reverseCache.size > 2000) reverseCache.clear();
  reverseCache.set(key, { at: Date.now(), value });
  return value;
}
