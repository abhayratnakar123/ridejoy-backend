/**
 * The trip brief: everything a rider told us that a search should use, beyond
 * where and when. Claude fills it when the key is set; these rules fill it
 * otherwise, so search is never worse than the rules alone.
 *
 * "I want to plan a western trip to Texas with my family, my hubby, myself
 * and our two kids, one is 17 and one is 9" →
 *   { wantsIdeas: true, states: ['TX'], themes: ['ranch'], adults: 2,
 *     kids: 2, kidAges: [17, 9], ... }
 */

import { US_STATE_NAMES } from '../../parks/us-states';
import { statesMentioned } from './interstates';
import {
  FUN,
  LENGTH,
  funFromNotes,
  isOpenEnded,
  skillNeeds,
  type Fun,
  type TripLength,
} from './trip-recommender';

export const SKILLS = ['beginner', 'mixed', 'experienced'] as const;
export type Skill = (typeof SKILLS)[number];

export interface TripBrief {
  /** Planning or asking for ideas, not looking up one place or one night. */
  wantsIdeas: boolean;
  /** States the trip is in or could be in (two-letter codes). */
  states: string[];
  themes: Fun[];
  adults: number | null;
  kids: number | null;
  kidAges: number[];
  skill: Skill | null;
  /** They need somewhere to sleep (not only stalls or a day ride). */
  needsLodging: boolean | null;
  length: TripLength | null;
}

export const EMPTY_BRIEF: TripBrief = {
  wantsIdeas: false,
  states: [],
  themes: [],
  adults: null,
  kids: null,
  kidAges: [],
  skill: null,
  needsLodging: null,
  length: null,
};

const WORD_NUM: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
};
const num = (s: string) => WORD_NUM[s.toLowerCase()] ?? Number(s);
const NUMW = `(\\d{1,2}|${Object.keys(WORD_NUM).join('|')})`;

/** Themes in words people use: "western" and "cowboy" are ranch life. */
function themesOf(t: string): Fun[] {
  const out = new Set<Fun>(funFromNotes(t));
  if (/\b(western|cowboy|cowgirl|wild west|dude ranch|rodeo)\b/.test(t))
    out.add('ranch');
  if (/\b(lesson|learn(ing)? to ride|clinic|training)\b/.test(t))
    out.add('clinics');
  return FUN.filter((f) => out.has(f));
}

/** The built-in reading of the brief. */
export function ruleBrief(text: string): TripBrief {
  const t = text.toLowerCase();
  const b: TripBrief = { ...EMPTY_BRIEF, kidAges: [], states: [], themes: [] };

  b.states = statesMentioned(text, US_STATE_NAMES);
  b.themes = themesOf(t);

  // Kids: "our two kids", "3 children", "my daughter and son".
  const kidsN = t.match(
    new RegExp(
      `\\b${NUMW}\\s+(?:kids?|children|child|teens?|boys|girls|grandkids)\\b`,
    ),
  );
  if (kidsN) b.kids = num(kidsN[1]);
  else {
    const named = t.match(
      /\b(daughter|son|kid|child|grandson|granddaughter|teen)\b/g,
    );
    if (named) b.kids = new Set(named).size > 1 ? named.length : 1;
  }
  // Ages: "one is 17 and the other is nine", "ages 9 and 17", "a 9 year old".
  if (b.kids || /\b(kids?|children|year[- ]old)\b/.test(t)) {
    const ages = [
      ...t.matchAll(
        new RegExp(
          `\\b(?:is|are|ages?|aged)\\s+${NUMW}\\b|\\b${NUMW}[- ]?(?:years?[- ]old|yo|yr)\\b`,
          'g',
        ),
      ),
    ]
      .map((m) => num(m[1] ?? m[2]))
      .filter((n) => n > 0 && n < 18);
    b.kidAges = [...new Set(ages)];
    if (!b.kids && b.kidAges.length) b.kids = b.kidAges.length;
  }
  // Adults: "my hubby, myself" → 2; "me and my friends" stays unknown.
  if (
    /\b(husband|hubby|wife|wifey|partner|boyfriend|girlfriend|spouse)\b/.test(t)
  )
    b.adults = 2;
  else if (/\b(just me|by myself|solo|alone)\b/.test(t)) b.adults = 1;

  const lv = skillNeeds(t);
  b.skill =
    lv.beginner && lv.experienced
      ? 'mixed'
      : lv.beginner
        ? 'beginner'
        : lv.experienced
          ? 'experienced'
          : null;
  if (
    (b.kidAges.some((a) => a < 12) || /\b(little ones|toddler)\b/.test(t)) &&
    !b.skill
  )
    b.skill = 'mixed';

  if (/\b(weekend|2 nights|two nights)\b/.test(t)) b.length = 'weekend';
  else if (/\b(a week|week[- ]long|7 days|six days)\b/.test(t))
    b.length = 'week';
  else if (/\b(day ride|for the day|afternoon)\b/.test(t)) b.length = 'day';

  if (/\b(cabin|house|lodge|room|stay|sleep|vacation|getaway|family)\b/.test(t))
    b.needsLodging = true;

  const urgent =
    /\b(tonight|tomorrow|right now|asap|layover|overnight stall|stalls? (for|near|in))\b/.test(
      t,
    );
  const planning =
    /\b(plan|planning|vacation|holiday|getaway|adventure|trip|bucket[- ]list|family|ideas?)\b/.test(
      t,
    );
  b.wantsIdeas = isOpenEnded(text) || (planning && !urgent);
  return b;
}

/** Claude's reading wins where it said something; the rules fill the rest. */
export function mergeBrief(
  rules: TripBrief,
  ai: Partial<TripBrief> | null,
): TripBrief {
  if (!ai) return rules;
  return {
    wantsIdeas: ai.wantsIdeas ?? rules.wantsIdeas,
    states: ai.states && ai.states.length ? ai.states : rules.states,
    themes: ai.themes && ai.themes.length ? ai.themes : rules.themes,
    adults: ai.adults ?? rules.adults,
    kids: ai.kids ?? rules.kids,
    kidAges: ai.kidAges && ai.kidAges.length ? ai.kidAges : rules.kidAges,
    skill: ai.skill ?? rules.skill,
    needsLodging: ai.needsLodging ?? rules.needsLodging,
    length: ai.length ?? rules.length,
  };
}

/** Keep only well-formed brief fields from model output. */
export function sanitizeBrief(o: Record<string, unknown>): Partial<TripBrief> {
  const ints = (v: unknown, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max
      ? v
      : null;
  const codes = Array.isArray(o.states)
    ? o.states
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => !!US_STATE_NAMES[s])
    : [];
  const themes = Array.isArray(o.themes)
    ? o.themes.filter((x): x is Fun =>
        (FUN as readonly string[]).includes(x as string),
      )
    : [];
  const ages = Array.isArray(o.kidAges)
    ? o.kidAges.filter(
        (a): a is number => typeof a === 'number' && a >= 0 && a < 18,
      )
    : [];
  return {
    ...(typeof o.wantsIdeas === 'boolean' && { wantsIdeas: o.wantsIdeas }),
    states: [...new Set(codes)].slice(0, 51),
    themes,
    adults: ints(o.adults, 40),
    kids: ints(o.kids, 40),
    kidAges: ages.slice(0, 12),
    skill: (SKILLS as readonly string[]).includes(o.skill as string)
      ? (o.skill as Skill)
      : null,
    needsLodging: typeof o.needsLodging === 'boolean' ? o.needsLodging : null,
    length: (LENGTH as readonly string[]).includes(o.length as string)
      ? (o.length as TripLength)
      : null,
  };
}

/** Tool-schema properties for Claude, merged into the trip tool. */
export const BRIEF_SCHEMA = {
  wantsIdeas: {
    type: 'boolean',
    description:
      'True when the rider is planning a trip or asking for ideas/recommendations ("plan a western trip to Texas with my family", "where should we go"). False when they want one concrete thing now ("stalls near Ocala tonight", "Sioux Falls to Phoenix with 3 horses").',
  },
  states: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Two-letter codes of the US states the trip is in or could be in. Regions become their states ("out west" → MT, WY, CO, UT, ID, NM, AZ...). Empty if none.',
  },
  themes: {
    type: 'array',
    items: { type: 'string', enum: [...FUN] },
    description:
      'What sounds fun: mountains, beach, ranch (western, cowboy, cattle drives, rodeo), clinics (lessons, training), relax.',
  },
  adults: {
    type: ['integer', 'null'],
    description: 'Adults travelling, including the rider.',
  },
  kids: {
    type: ['integer', 'null'],
    description: 'Children travelling (under 18).',
  },
  kidAges: {
    type: 'array',
    items: { type: 'integer' },
    description: "Children's ages if given.",
  },
  skill: {
    type: ['string', 'null'],
    enum: [...SKILLS, null],
    description:
      'Riding experience of the group: beginner, mixed (some new, some experienced, or kids), experienced.',
  },
  needsLodging: {
    type: ['boolean', 'null'],
    description:
      'True when the people need somewhere to sleep, not just stalls for horses or a day ride.',
  },
  length: {
    type: ['string', 'null'],
    enum: [...LENGTH, null],
    description: 'day, weekend, week, or longer.',
  },
} as const;
