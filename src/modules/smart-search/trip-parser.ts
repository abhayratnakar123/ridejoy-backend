/**
 * Reads a trip the way a rider would say it — "Sioux Falls to Phoenix with
 * 3 horses, leaving March 12", "a stall near Amarillo tonight", "bucket-list
 * ride in Ireland" — into the pieces search needs. Free and instant; the AI
 * reader (ai-trip-parser.ts) only fills in what this one could not.
 */

export const TRIP_KINDS = ['route', 'place', 'browse'] as const;
export type TripKind = (typeof TRIP_KINDS)[number];

export const TRIP_CATEGORIES = [
  'overnight',
  'weekend',
  'day_ride',
  'bucket_list',
  'ride_our_horses',
] as const;
export type TripCategory = (typeof TRIP_CATEGORIES)[number];

export interface TripIntent {
  kind: TripKind;
  /** Where the drive starts (route trips). */
  from: string | null;
  /** Where the drive ends (route trips). */
  to: string | null;
  /** The place to search around (place trips). */
  near: string | null;
  /** First night / day, YYYY-MM-DD. */
  date: string | null;
  nights: number | null;
  horses: number | null;
  people: number | null;
  category: TripCategory | null;
  horsesProvided: boolean;
  bigRig: boolean;
  /** Bringing a dog, cat or other pet: only pet-friendly stays. */
  pets: boolean;
}

export const EMPTY_INTENT: TripIntent = {
  kind: 'browse',
  from: null,
  to: null,
  near: null,
  date: null,
  nights: null,
  horses: null,
  people: null,
  category: null,
  horsesProvided: false,
  bigRig: false,
  pets: false,
};

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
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
  couple: 2,
  pair: 2,
};
const NUM = `(\\d{1,2}|${Object.keys(WORD_NUMBERS).join('|')})`;
const toNum = (s: string): number => WORD_NUMBERS[s.toLowerCase()] ?? Number(s);

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** A month/day with no year means the next time that date comes round. */
function upcoming(today: Date, month: number, day: number): string | null {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  let y = today.getUTCFullYear();
  let d = new Date(Date.UTC(y, month, day));
  if (d.getUTCMonth() !== month) return null;
  if (d.getTime() < today.getTime() - 86_400_000) {
    y += 1;
    d = new Date(Date.UTC(y, month, day));
  }
  return iso(d);
}

export function parseDate(
  text: string,
  today: Date,
): { date: string; match: string } | null {
  const t = text.toLowerCase();
  const day0 = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );

  const rel: Array<[RegExp, (m: RegExpMatchArray) => Date]> = [
    [/\b(tonight|today|this evening)\b/, () => day0],
    [/\btomorrow( night)?\b/, () => addDays(day0, 1)],
    [
      /\b(this|next) weekend\b/,
      (m) => {
        const toFri = (5 - day0.getUTCDay() + 7) % 7;
        return addDays(day0, toFri + (m[1] === 'next' ? 7 : 0));
      },
    ],
    [
      /\b(this|next|on) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/,
      (m) => {
        const want = WEEKDAYS.indexOf(m[2]);
        let diff = (want - day0.getUTCDay() + 7) % 7;
        if (m[1] === 'next' && diff < 7) diff += diff === 0 ? 7 : 0;
        return addDays(day0, diff);
      },
    ],
  ];
  for (const [re, fn] of rel) {
    const m = t.match(re);
    if (m) return { date: iso(fn(m)), match: m[0] };
  }

  // "March 12", "Mar 12th", "12 March"
  const monthRe =
    '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
  let m = t.match(new RegExp(`\\b${monthRe}\\s+(\\d{1,2})(st|nd|rd|th)?\\b`));
  if (m) {
    const d = upcoming(day0, MONTHS.indexOf(m[1].slice(0, 3)), Number(m[2]));
    if (d) return { date: d, match: m[0] };
  }
  m = t.match(
    new RegExp(`\\b(\\d{1,2})(st|nd|rd|th)?\\s+(of\\s+)?${monthRe}\\b`),
  );
  if (m) {
    const d = upcoming(day0, MONTHS.indexOf(m[4].slice(0, 3)), Number(m[1]));
    if (d) return { date: d, match: m[0] };
  }
  // "3/12", "3/12/27"
  m = t.match(/\b(\d{1,2})\/(\d{1,2})(\/(\d{2,4}))?\b/);
  if (m) {
    if (m[4]) {
      const y = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
      const d = new Date(Date.UTC(y, Number(m[1]) - 1, Number(m[2])));
      if (d.getUTCMonth() === Number(m[1]) - 1)
        return { date: iso(d), match: m[0] };
    } else {
      const d = upcoming(day0, Number(m[1]) - 1, Number(m[2]));
      if (d) return { date: d, match: m[0] };
    }
  }
  return null;
}

const CATEGORY_RULES: Array<[RegExp, TripCategory]> = [
  [
    /\b(bucket[- ]?list|once in a lifetime|dream (ride|trip)|abroad|overseas|safari|riding holiday|riding vacation)\b/,
    'bucket_list',
  ],
  [
    /\b(horses? (are |is )?provided|provide (the )?horses?|their horses?|rent a horse|don'?t have a horse|without (my|a) horse|no horse|no trailer|ride your horses|ride their horses)\b/,
    'ride_our_horses',
  ],
  [
    /\b(trail ride|riding lesson|lessons?|pony|day ride|clinic|cattle drive|ride for the day|go riding)\b/,
    'day_ride',
  ],
  [
    /\b(weekend|getaway|cabins?|vacation|retreat|camping|camp out|campsite|rv site)\b/,
    'weekend',
  ],
  [
    /\b(stall|stalls|paddock|overnight|layover|lay over|stop over|stopover|place to stay|turnout|hauling|haul|horse hotel)\b/,
    'overnight',
  ],
];

/** Place words: letters, spaces, periods, apostrophes, hyphens, and a ", ST" tail. */
const PLACE = "([a-z][a-z .'-]*?(?:,\\s*[a-z]{2,}(?:\\s[a-z]+)?)?)";
const STOP =
  '(?=\\s+(?:with|and|leaving|starting|on|in|this|next|for|tonight|today|tomorrow|by|around|near|pulling|hauling|where|who|that|so|because|but|then|via|through|to|\\d)\\b|[.,;!?]|$)';

/** Words that never belong to a place name: "I want to go to Ocala" is not a route from "I want". */
const NOT_PLACE =
  /\b(i|i'?m|we|we'?re|want|wants|need|needs|looking|go|going|get|got|would|like|love|trip|ride|riding|stay|staying|find|book|somewhere|place|stall|stalls|horse|horses|weekend|cabin|night|nights|day|days|week|lesson|trail|planning|plan|move|moving|ship|take|bring|with|for)\b/;

const GENERIC_PLACE_WORDS = new Set(
  (
    'a an some any adventure adventures beach beaches ocean shore coast coastal ' +
    'mountain mountains hills hill woods forest forests desert lake lakes river rivers ' +
    'countryside country city town area region state states park parks trail trails ' +
    'getaway getaways vacation vacations escape retreat place places spot spots ' +
    'somewhere anywhere everywhere farm farms ranch ranches barn barns cabin cabins ' +
    'sun snow warm warmer cold weather fun nice good new different quiet scenic ' +
    'north south east west northern southern eastern western midwest ' +
    'both all us them each other bored together ' +
    'america american usa united out'
  ).split(' '),
);

function cleanPlace(s: string | undefined): string | null {
  if (!s) return null;
  const p = s
    .replace(
      /^.*\b(?:driving|hauling|traveling|travelling|going|heading|headed|coming|moving|riding|trip)\s+(?:from|to|down to|up to|out to|over to)?\s*/,
      '',
    )
    .replace(/\b(the|my|our)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[ ,.-]+$/g, '')
    .trim();
  if (p.length < 2) return null;
  if (/^(here|there|home|town|me|us)$/.test(p)) return null;
  if (NOT_PLACE.test(p) || /\d/.test(p)) return null;
  // "a riding adventure", "near the beach", "in the mountains": kinds of
  // places, not places. (A real name has at least one other word: West Virginia.)
  if (p.split(/[\s,]+/).every((w) => GENERIC_PLACE_WORDS.has(w))) return null;
  return p
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/,\s*([A-Za-z]{2})$/, (_, st: string) => `, ${st.toUpperCase()}`);
}

/**
 * "… Sioux Falls, SD to Phoenix …": for each "to", the place after it runs up
 * to the next clause, and the place before it is the longest run of up to
 * five words that reads as a place ("2 horses Ocala to …" gives "Ocala").
 */
function findRoute(t: string): { from: string; to: string } | null {
  const sep = /\s(?:to|->|→|towards|toward|down to|up to|over to)\s/g;
  for (const m of t.matchAll(sep)) {
    const idx = m.index ?? 0;
    const right = t.slice(idx + m[0].length);
    const rm = right.match(new RegExp(`^${PLACE}${STOP}`));
    const to = cleanPlace(rm?.[1]);
    if (!to) continue;
    const words = t.slice(0, idx).trim().split(' ');
    for (let k = Math.min(5, words.length); k >= 1; k--) {
      const from = cleanPlace(
        words
          .slice(-k)
          .join(' ')
          .replace(/^.*\bfrom\s+/, ''),
      );
      if (from && from.toLowerCase() !== to.toLowerCase()) return { from, to };
    }
  }
  return null;
}

export function parseTrip(text: string, today: Date = new Date()): TripIntent {
  const raw = ` ${text.toLowerCase().replace(/[“”"]/g, '').replace(/\s+/g, ' ')} `;
  const out: TripIntent = { ...EMPTY_INTENT };

  const date = parseDate(raw, today);
  if (date) out.date = date.date;
  // Take the date out so "leaving March 12" never reads as part of a place.
  let t = date ? raw.replace(date.match, ' ') : raw;
  t = t.replace(
    /\b(leaving|starting|departing|heading out|on)\s+(?=[,.]|$)/g,
    ' ',
  );

  const horses = t.match(
    new RegExp(
      `\\b${NUM}\\s+(?:of\\s+(?:my|our)\\s+)?(?:horses?|head|mares?|geldings?|ponies|minis?|mules?)\\b`,
    ),
  );
  // "a horse hotel for two horses": the real count beats the "a" in "a horse hotel".
  const counted = [
    ...t.matchAll(
      new RegExp(
        `\\b${NUM}\\s+(?:of\\s+(?:my|our)\\s+)?(?:horses?|head|mares?|geldings?|ponies|minis?|mules?)\\b`,
        'g',
      ),
    ),
  ].find((m) => !/^an?$/.test(m[1]));
  if (counted) out.horses = toNum(counted[1]);
  else if (
    horses &&
    /\b(an?)\s+horse\s+(hotel|motel|camp|trailer|farm|show|park|trail|friendly|stall)/.test(
      t,
    )
  )
    out.horses = null;
  else if (horses) out.horses = toNum(horses[1]);
  else if (/\b(my|our|a) (horse|mare|gelding|pony|mule)\b/.test(t))
    out.horses = 1;

  const people = t.match(
    new RegExp(
      `\\b${NUM}\\s+(?:people|persons|riders|adults|guests|of us|humans|friends)\\b`,
    ),
  );
  // "a weekend getaway for two": a number after "for" that isn't horses or time.
  const forN = t.match(
    new RegExp(
      `\\bfor ${NUM}\\b(?!\\s*(?:horses?|nights?|days?|weeks?|months?|hours?|hrs?|stalls?|rigs?|trailers?|dollars?|bucks|\\$))`,
    ),
  );
  if (people)
    out.people = toNum(people[1]) + (/\b(friends)\b/.test(people[0]) ? 1 : 0);
  else if (forN && !/^an?$/i.test(forN[1]) && toNum(forN[1]) <= 20)
    out.people = toNum(forN[1]);
  else if (/\b(couples?'?s?|romantic|honeymoon|anniversary)\b/.test(t))
    out.people = 2;
  else if (
    /\b(my|our) (husband|wife|partner|spouse|daughter|son|friend|mom|dad|sister|brother)\b|\bme and (my|a) \w+|\bthe two of us\b/.test(
      t,
    )
  )
    out.people = 2;
  else if (/\b(solo|by myself|just me|alone)\b/.test(t)) out.people = 1;

  const nights = t.match(new RegExp(`\\b${NUM}\\s+nights?\\b`));
  if (nights) out.nights = toNum(nights[1]);

  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(t)) {
      out.category = cat;
      break;
    }
  }
  if (out.category === 'ride_our_horses') out.horsesProvided = true;
  if (
    /\b(big[- ]?rig|semi|18[- ]?wheeler|tractor[- ]?trailer|living quarters|lq trailer|gooseneck|long rig|big trailer)\b/.test(
      t,
    )
  )
    out.bigRig = true;
  if (bringsPets(t)) out.pets = true;

  const route = findRoute(t);
  if (route) {
    out.kind = 'route';
    out.from = route.from;
    out.to = route.to;
    if (!out.category) out.category = 'overnight';
    return out;
  }

  for (const near of t.matchAll(
    new RegExp(
      `\\b(?:near|around|outside(?: of)?|close to|by|in|at|to)\\s+${PLACE}${STOP}`,
      'g',
    ),
  )) {
    const place = cleanPlace(near[1]);
    if (place) {
      out.kind = 'place';
      out.near = place;
      break;
    }
  }
  return out;
}

/** "with my dog", "bringing the pups", "our cat comes too" — not "dog-friendly town" only. */
const PET =
  /\b(dogs?|pupp(y|ies)|pups?|doggos?|pooch(es)?|cats?|kitt(y|ies|ens?)|pets?|corgis?|border collies?)\b/;
export function bringsPets(text: string): boolean {
  const t = text.toLowerCase();
  if (
    /\b(no|without|not bringing|leaving) (my |our |the )?(dogs?|pets?|cats?)\b/.test(
      t,
    )
  )
    return false;
  return PET.test(t);
}
