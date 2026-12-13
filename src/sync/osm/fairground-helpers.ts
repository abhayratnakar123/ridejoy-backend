import type { OverpassElement } from './overpass.client';

export interface FairgroundCandidate {
  /** "way/123", "node/456", "relation/789". */
  osmId: string;
  name: string;
  lat: number;
  lng: number;
  streetAddress: string | null;
  city: string | null;
  zip: string | null;
  websiteUrl: string | null;
  phone: string | null;
  raw: OverpassElement;
}

/**
 * Tags that mark a thing *at* or *named after* a fairground rather than the
 * grounds themselves: "Fairgrounds Rd", the fairground parking lot, a barn.
 */
const NOT_THE_GROUNDS = ['highway', 'building', 'parking', 'railway', 'barrier', 'shop', 'public_transport', 'waterway'];

/** Two records closer than this are the same fairground mapped twice. */
const SAME_PLACE_METERS = 1500;

function isFairgroundTagged(tags: Record<string, string>): boolean {
  return tags.leisure === 'fairground' || tags.landuse === 'fairground';
}

/** "Brown County Fair Grounds" and "Brown County Fairgrounds" are one name. */
export function normalizeFairgroundName(name: string): string {
  return name
    .toLowerCase()
    .replace(/fair\s*grounds?/g, 'fairground')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Great-circle distance in meters. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** How good a record is as "the" fairground: tagged areas beat bare points. */
function rank(c: FairgroundCandidate): number {
  const tags = c.raw.tags ?? {};
  return (isFairgroundTagged(tags) ? 4 : 0) + (c.raw.type === 'node' ? 0 : 2) + (tags.website ? 1 : 0);
}

function tidyUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim();
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

function toCandidate(e: OverpassElement): FairgroundCandidate | null {
  const tags = e.tags ?? {};
  const name = tags.name?.trim();
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  if (!name || lat === undefined || lng === undefined) return null;
  if (!isFairgroundTagged(tags) && NOT_THE_GROUNDS.some((k) => tags[k] !== undefined)) return null;
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  return {
    osmId: `${e.type}/${e.id}`,
    name,
    lat,
    lng,
    streetAddress: street || null,
    city: tags['addr:city']?.trim() || null,
    zip: tags['addr:postcode']?.trim().slice(0, 10) || null,
    websiteUrl: tidyUrl(tags.website ?? tags['contact:website'] ?? tags.url),
    phone: (tags.phone ?? tags['contact:phone'])?.trim().slice(0, 64) || null,
    raw: e,
  };
}

/**
 * Turns one state's Overpass result into one candidate per fairground: drops
 * roads/barns/lots that merely share the name, then merges records of the
 * same place (same name, or within 1.5 km) keeping the best-mapped one and
 * borrowing address/website/phone from the others.
 */
export function pickFairgrounds(elements: OverpassElement[]): FairgroundCandidate[] {
  const candidates = elements
    .map(toCandidate)
    .filter((c): c is FairgroundCandidate => c !== null)
    .sort((a, b) => rank(b) - rank(a));

  const kept: FairgroundCandidate[] = [];
  for (const c of candidates) {
    const key = normalizeFairgroundName(c.name);
    const twin = kept.find(
      (k) => normalizeFairgroundName(k.name) === key || distanceMeters(k, c) < SAME_PLACE_METERS,
    );
    if (!twin) {
      kept.push({ ...c });
      continue;
    }
    twin.streetAddress ??= c.streetAddress;
    twin.city ??= c.city;
    twin.zip ??= c.zip;
    twin.websiteUrl ??= c.websiteUrl;
    twin.phone ??= c.phone;
  }
  return kept;
}

/** "Dane County Fairgrounds", "WI" → "dane-county-fairgrounds-wi". */
export function fairgroundSlug(name: string, state: string): string {
  return `${name} ${state}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}
