import { Logger } from '@nestjs/common';
import { TRIP_CATEGORIES, TRIP_KINDS, type TripIntent } from './trip-parser';
import { BRIEF_SCHEMA, sanitizeBrief, type TripBrief } from './trip-brief';

/**
 * Claude reads the trip when the built-in reader is unsure. One short call
 * (well under a cent); it never throws, and a slow or failed call just means
 * the built-in reading stands.
 */

const logger = new Logger('AiTripParser');
const TIMEOUT_MS = 6000;

const TOOL = {
  name: 'record_trip',
  description: 'Record what the rider is looking for.',
  input_schema: {
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: [...TRIP_KINDS],
        description:
          'route = driving from one place to another and needs stops along the way; place = wants something in or near one place; browse = no place given.',
      },
      from: {
        type: ['string', 'null'],
        description: 'Route start, as "City, ST" for US places.',
      },
      to: {
        type: ['string', 'null'],
        description: 'Route end, as "City, ST" for US places.',
      },
      near: {
        type: ['string', 'null'],
        description:
          'For place trips: the town, state or country to search around, as "City, ST" in the US.',
      },
      date: {
        type: ['string', 'null'],
        description: 'First night or day, YYYY-MM-DD.',
      },
      nights: { type: ['integer', 'null'] },
      horses: {
        type: ['integer', 'null'],
        description: 'Horses the rider is bringing.',
      },
      people: {
        type: ['integer', 'null'],
        description: 'People travelling, including the rider.',
      },
      category: {
        type: ['string', 'null'],
        enum: [...TRIP_CATEGORIES, null],
        description:
          'overnight = stalls/layover while hauling; weekend = getaway stay; day_ride = trail ride, lesson or clinic; bucket_list = once-in-a-lifetime trip, often abroad; ride_our_horses = the rider has no horse and wants the host to provide one.',
      },
      horsesProvided: {
        type: 'boolean',
        description: 'True when the rider wants the host to provide the horse.',
      },
      bigRig: {
        type: 'boolean',
        description:
          'True when hauling a big rig, semi, gooseneck or living-quarters trailer.',
      },
      pets: {
        type: 'boolean',
        description:
          'True when the rider is bringing a dog, cat or other pet (not counting horses).',
      },
      ...BRIEF_SCHEMA,
    },
    required: [
      'kind',
      'from',
      'to',
      'near',
      'date',
      'nights',
      'horses',
      'people',
      'category',
      'horsesProvided',
      'bigRig',
      'pets',
      'wantsIdeas',
      'states',
      'themes',
    ],
  },
} as const;

export async function aiParseTrip(
  text: string,
  today: Date,
  apiKey: string,
  model: string,
): Promise<{ intent: Partial<TripIntent>; brief: Partial<TripBrief> } | null> {
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        // A key pasted into a dashboard can pick up a line break.
        'x-api-key': apiKey.replace(/\s+/g, ''),
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model,
        max_tokens: 700,
        system:
          `You read trip requests for RideJoy, a horse-travel booking app (horse hotels and layover stalls, cabins, ` +
          `guided rides, riding vacations, cattle drives). Today is ${today.toISOString().slice(0, 10)}. ` +
          'Dates without a year mean the next time that date comes round. Only record what the rider said or clearly meant; ' +
          'leave anything else null. A state or region is not a "near" place: put it in states. ' +
          '"near" is only for a town, city, park or ZIP. Words like adventure, America, the beach, the mountains are not places. ' +
          'Count people carefully: "my hubby, myself and our two kids" is 2 adults and 2 kids (people = 4).',
        tools: [TOOL],
        tool_choice: { type: 'tool', name: TOOL.name },
        messages: [{ role: 'user', content: text.slice(0, 500) }],
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as {
        error?: { type?: string; message?: string };
      } | null;
      logger.warn(
        `Smart search AI call failed: ${res.status} ${err?.error?.type ?? ''} ${(err?.error?.message ?? '').slice(0, 200)}`,
      );
      return null;
    }
    const body = (await res.json()) as {
      content?: Array<{ type: string; input?: unknown }>;
    };
    const input = body.content?.find((c) => c.type === 'tool_use')?.input;
    if (!input || typeof input !== 'object') return null;
    const o = input as Record<string, unknown>;
    return { intent: sanitize(o), brief: sanitizeBrief(o) };
  } catch (e) {
    // Never log the error text: header errors quote the key itself.
    logger.warn(`Smart search AI call failed: ${(e as Error).name}`);
    return null;
  }
}

// Models sometimes fill an unknown field with a placeholder instead of null.
const PLACEHOLDER =
  /^[{[(<]*\s*(unknown|none|null|n\/?a|tbd|unspecified|not specified|-+)\s*[}\])>]*$/i;
const str = (v: unknown) =>
  typeof v === 'string' && v.trim() && !PLACEHOLDER.test(v.trim())
    ? v.trim().slice(0, 120)
    : null;
const int = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max ? v : null;

/** Never trust the shape of model output: keep only well-formed fields. */
export function sanitize(o: Record<string, unknown>): Partial<TripIntent> {
  const kind = (TRIP_KINDS as readonly string[]).includes(o.kind as string)
    ? (o.kind as TripIntent['kind'])
    : undefined;
  const category = (TRIP_CATEGORIES as readonly string[]).includes(
    o.category as string,
  )
    ? (o.category as TripIntent['category'])
    : null;
  const date =
    typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date)
      ? o.date
      : null;
  return {
    ...(kind && { kind }),
    from: str(o.from),
    to: str(o.to),
    near: str(o.near),
    date,
    nights: int(o.nights, 60),
    horses: int(o.horses, 40),
    people: int(o.people, 40),
    category,
    horsesProvided: o.horsesProvided === true,
    bigRig: o.bigRig === true,
    pets: o.pets === true,
  };
}

/** The AI reading wins where it found something; the built-in one fills the rest. */
export function mergeIntents(
  rules: TripIntent,
  ai: Partial<TripIntent> | null,
): TripIntent {
  if (!ai) return rules;
  const pick = <K extends keyof TripIntent>(k: K): TripIntent[K] =>
    (ai[k] ?? null) !== null && ai[k] !== undefined
      ? (ai[k] as TripIntent[K])
      : rules[k];
  const merged: TripIntent = {
    kind: ai.kind ?? rules.kind,
    from: pick('from'),
    to: pick('to'),
    near: pick('near'),
    date: pick('date'),
    nights: pick('nights'),
    horses: pick('horses'),
    people: pick('people'),
    category: pick('category'),
    horsesProvided: rules.horsesProvided || ai.horsesProvided === true,
    bigRig: rules.bigRig || ai.bigRig === true,
    pets: rules.pets || ai.pets === true,
  };
  if (merged.kind === 'route' && !(merged.from && merged.to))
    merged.kind = merged.near ? 'place' : 'browse';
  if (merged.kind === 'place' && !merged.near) merged.kind = 'browse';
  return merged;
}
