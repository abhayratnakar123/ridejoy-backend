import { createHash } from 'crypto';

/**
 * What a listing offers, read once by Claude from everything the host wrote.
 * Search uses these instead of guessing from words in the description, so
 * "family trip with a beginner" finds places that actually take kids and
 * beginners, however the host happened to phrase it.
 */

export const TRAIT_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type TraitLevel = (typeof TRAIT_LEVELS)[number];

export const TRAIT_LODGING = [
  'camping',
  'rv_hookups',
  'cabin',
  'house',
  'room',
  'lodge',
  'bunkhouse',
  'glamping',
] as const;
export type TraitLodging = (typeof TRAIT_LODGING)[number];

/** The first five match the trip questions' "what sounds fun" choices. */
export const TRAIT_THEMES = [
  'mountains',
  'beach',
  'ranch',
  'clinics',
  'relax',
  'cattle_drive',
  'trail_riding',
  'lake',
  'desert',
  'forest',
  'historic',
  'wildlife',
  'competition',
  'winery',
] as const;
export type TraitTheme = (typeof TRAIT_THEMES)[number];

export interface ListingTraits {
  kidFriendly: 'yes' | 'no' | 'unknown';
  minRiderAge: number | null;
  riderLevels: TraitLevel[];
  horsesProvided: boolean | null;
  bringYourOwnHorse: boolean | null;
  rideFromProperty: boolean | null;
  layoverOnly: boolean | null;
  lodging: TraitLodging[];
  themes: TraitTheme[];
  bigRig: boolean | null;
  keywords: string[];
}

export const TRAITS_VERSION = 1;

export const TRAITS_TOOL = {
  name: 'record_listing_traits',
  description: 'Record what this horse-travel listing offers.',
  input_schema: {
    type: 'object',
    properties: {
      kidFriendly: {
        type: 'string',
        enum: ['yes', 'no', 'unknown'],
        description:
          'yes = says families/kids/children are welcome or it has kid activities; no = adults only or says no children; unknown = not mentioned.',
      },
      minRiderAge: {
        type: ['integer', 'null'],
        description: 'Youngest rider or guest age the listing states, if any.',
      },
      riderLevels: {
        type: 'array',
        items: { type: 'string', enum: [...TRAIT_LEVELS] },
        description:
          'Riding levels the listing says it suits. "All levels" = all three. Empty when not stated.',
      },
      horsesProvided: {
        type: ['boolean', 'null'],
        description: 'The host provides horses for guests to ride.',
      },
      bringYourOwnHorse: {
        type: ['boolean', 'null'],
        description: 'Guests can bring and keep their own horses here.',
      },
      rideFromProperty: {
        type: ['boolean', 'null'],
        description:
          'Riding trails on the property, straight from it, or at a park or forest next door.',
      },
      layoverOnly: {
        type: ['boolean', 'null'],
        description:
          'Mainly an overnight stop for people hauling horses (stalls/paddocks/RV spot), not a riding destination.',
      },
      lodging: {
        type: 'array',
        items: { type: 'string', enum: [...TRAIT_LODGING] },
        description: 'Where people can sleep. Empty when only horses stay.',
      },
      themes: {
        type: 'array',
        items: { type: 'string', enum: [...TRAIT_THEMES] },
        description:
          'Only themes the listing clearly offers. relax = a restful getaway or spa-like stay; clinics = lessons, clinics or training.',
      },
      bigRig: {
        type: ['boolean', 'null'],
        description:
          'Room for big rigs: large trailers, living-quarters trailers or pull-through parking.',
      },
      keywords: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Up to 10 short search words a rider might use for this place (e.g. "lake", "cowboy", "gaited horses"). No place names.',
      },
    },
    required: ['kidFriendly', 'riderLevels', 'lodging', 'themes', 'keywords'],
  },
} as const;

export const TRAITS_SYSTEM =
  'You read listings on RideJoy, a horse-travel booking app (horse hotels and layover stalls, cabins, ' +
  'guided rides, riding vacations, cattle drives). Record only what the host wrote or clearly meant. ' +
  'Leave a field null or empty when the listing does not say. Never guess from the location.';

export interface TraitSource {
  title: string | null;
  description: string | null;
  highlight: string | null;
  listingCategory: string | null;
  listingSubType: string | null;
  propertyType: string | null;
  city: string | null;
  state: string | null;
  guestCapacity: number | null;
  numberOfStalls: number | null;
  numberOfPaddocks: number | null;
  maxTrailerLength: number | null;
  horseSpace: string | null;
  amenities: unknown;
  rules: unknown;
  details: unknown;
}

const json = (v: unknown) =>
  v === null || v === undefined ? '' : JSON.stringify(v).slice(0, 2500);

/** The listing as one text block for Claude. */
export function traitPrompt(s: TraitSource): string {
  const lines = [
    `Title: ${s.title ?? ''}`,
    `Category: ${s.listingCategory ?? ''} ${s.listingSubType ?? ''} ${s.propertyType ?? ''}`.trim(),
    s.highlight ? `Highlight: ${s.highlight}` : '',
    `Description: ${(s.description ?? '').slice(0, 5000)}`,
    s.horseSpace ? `Horse space: ${s.horseSpace}` : '',
    s.guestCapacity ? `Guests: ${s.guestCapacity}` : '',
    s.numberOfStalls ? `Stalls: ${s.numberOfStalls}` : '',
    s.numberOfPaddocks ? `Paddocks: ${s.numberOfPaddocks}` : '',
    s.maxTrailerLength ? `Max trailer length (ft): ${s.maxTrailerLength}` : '',
    s.amenities ? `Amenities: ${json(s.amenities)}` : '',
    s.rules ? `Rules: ${json(s.rules)}` : '',
    s.details ? `Details: ${json(s.details)}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/** Changes when anything Claude reads changes, so edits get re-read. */
export function traitHash(s: TraitSource): string {
  return createHash('sha1')
    .update(`v${TRAITS_VERSION}\n${traitPrompt(s)}`)
    .digest('hex');
}

const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is T => allowed.includes(x as T)))]
    : [];

/** Never trust model output: keep only well-formed fields. */
export function sanitizeTraits(o: Record<string, unknown>): ListingTraits {
  const age = o.minRiderAge;
  return {
    kidFriendly:
      o.kidFriendly === 'yes' || o.kidFriendly === 'no'
        ? o.kidFriendly
        : 'unknown',
    minRiderAge:
      typeof age === 'number' && Number.isInteger(age) && age > 0 && age < 99
        ? age
        : null,
    riderLevels: pick(o.riderLevels, TRAIT_LEVELS),
    horsesProvided: bool(o.horsesProvided),
    bringYourOwnHorse: bool(o.bringYourOwnHorse),
    rideFromProperty: bool(o.rideFromProperty),
    layoverOnly: bool(o.layoverOnly),
    lodging: pick(o.lodging, TRAIT_LODGING),
    themes: pick(o.themes, TRAIT_THEMES),
    bigRig: bool(o.bigRig),
    keywords: Array.isArray(o.keywords)
      ? o.keywords
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim().toLowerCase().slice(0, 40))
          .filter(Boolean)
          .slice(0, 10)
      : [],
  };
}

/** Read stored traits defensively (old rows, hand edits). */
export function readTraits(v: unknown): ListingTraits | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return sanitizeTraits(v as Record<string, unknown>);
}
