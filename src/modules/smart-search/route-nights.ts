/**
 * Where a hauler stops each night on a drive: every `hoursPerDay` hours of
 * driving, measured along the route line. Pure maths, no lookups.
 */

export const DEFAULT_HOURS_PER_DAY = 8;
export const MAX_NIGHTS = 12;
const METERS_PER_MILE = 1609.344;

export interface NightPoint {
  night: number;
  latitude: number;
  longitude: number;
  /** Miles driven from the start when you stop. */
  miles: number;
}

function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function nightStops(
  coordinates: Array<[number, number]>,
  durationSeconds: number,
  hoursPerDay: number = DEFAULT_HOURS_PER_DAY,
): NightPoint[] {
  if (coordinates.length < 2 || durationSeconds <= 0 || hoursPerDay <= 0)
    return [];
  const totalHours = durationSeconds / 3600;
  // An hour or less left after the last full day is driven the same day.
  const count = Math.min(
    MAX_NIGHTS,
    Math.max(0, Math.ceil((totalHours - 1) / hoursPerDay) - 1),
  );
  if (count === 0) return [];

  const cum = [0];
  for (let i = 1; i < coordinates.length; i++) {
    cum.push(cum[i - 1] + haversineMeters(coordinates[i - 1], coordinates[i]));
  }
  const lineMeters = cum[cum.length - 1];

  const out: NightPoint[] = [];
  let j = 1;
  for (let n = 1; n <= count; n++) {
    const target = Math.min(1, (n * hoursPerDay) / totalHours) * lineMeters;
    while (j < cum.length - 1 && cum[j] < target) j++;
    const seg = cum[j] - cum[j - 1] || 1;
    const f = Math.max(0, Math.min(1, (target - cum[j - 1]) / seg));
    const [a, b] = [coordinates[j - 1], coordinates[j]];
    out.push({
      night: n,
      longitude: a[0] + (b[0] - a[0]) * f,
      latitude: a[1] + (b[1] - a[1]) * f,
      miles: Math.round(target / METERS_PER_MILE),
    });
  }
  return out;
}

/** "per night", "per horse"… from a listing's pricing block, for a card. */
export function priceUnit(pricing: unknown): string {
  const p = (pricing && typeof pricing === 'object' ? pricing : {}) as Record<
    string,
    unknown
  >;
  // The host's switches decide; a leftover price with its switch off does not.
  const anySwitch = Object.keys(p).some(
    (k) => k.endsWith('Enabled') && p[k] === true,
  );
  const on = (k: string) =>
    anySwitch
      ? p[`${k}Enabled`] === true
      : typeof p[k] === 'number' && p[k] > 0;
  if (on('perNight')) return 'per night';
  if (on('perHorse')) return 'per horse';
  if (on('perStall') || on('perStallWithRun') || on('perTieStall'))
    return 'per stall';
  if (on('perPaddock')) return 'per paddock';
  if (on('perPasture')) return 'per pasture';
  if (on('perRig')) return 'per rig';
  if (on('perPerson') || on('flatRatePerPerson')) return 'per person';
  if (on('perDay')) return 'per day';
  return 'per night';
}
