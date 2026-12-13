/**
 * "Recommend a trip for me": the answers from the short trip chat (when, how
 * long, horses, how far, what sounds fun, who's coming) turned into three
 * curated trips, each a place with a few stays. Pure functions; the service
 * fetches candidate listings and hands them in.
 */

import { US_STATE_NAMES as STATE_NAMES } from '../../parks/us-states';
import type { ListingTraits } from './listing-traits';

export const WHEN = ['now', '1-2w', '1-3m', '4-6m', '6m+'] as const;
export type When = (typeof WHEN)[number];
export const LENGTH = ['day', 'weekend', 'week', 'longer'] as const;
export type TripLength = (typeof LENGTH)[number];
export const DISTANCE = ['close', 'day', 'anywhere'] as const;
export type Distance = (typeof DISTANCE)[number];
export const FUN = ['mountains', 'beach', 'ranch', 'clinics', 'relax'] as const;
export type Fun = (typeof FUN)[number];
export const WHO = ['solo', 'partner', 'family', 'friends'] as const;
export type Who = (typeof WHO)[number];

export interface TripAnswers {
  when?: When | null;
  length?: TripLength | null;
  /** 'own' = bringing my horses, 'theirs' = ride the host's horses. */
  horses?: 'own' | 'theirs' | null;
  horseCount?: number | null;
  distance?: Distance | null;
  fun?: Fun[] | null;
  who?: Who | null;
  /** Anything the rider typed instead of tapping, matched for fun words too. */
  notes?: string | null;
  /** Only these states (two-letter codes). */
  states?: string[] | null;
  /** Bringing a dog or other pet. */
  pets?: boolean | null;
}

export interface Candidate {
  id: string;
  title: string;
  description: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  listingCategory: string | null;
  isPremium: boolean;
  horsesProvided: boolean;
  bigRig: boolean;
  basePrice: number | null;
  priceUnit: string;
  coverImage: string | null;
  miles: number | null;
  availabilityType: string | null;
  seasonStart: string | null;
  seasonEnd: string | null;
  seasonRecurring: boolean;
  latitude?: number | null;
  longitude?: number | null;
  /** What Claude read from the listing; null until it has been read. */
  traits?: ListingTraits | null;
}

export interface TripStay {
  id: string;
  title: string;
  city: string | null;
  state: string | null;
  coverImage: string | null;
  basePrice: number | null;
  priceUnit: string;
  listingCategory: string | null;
  milesAway: number | null;
  horsesProvided: boolean;
  bigRigFriendly: boolean;
  latitude: number | null;
  longitude: number | null;
}

export interface TripIdea {
  title: string;
  place: string;
  why: string;
  milesAway: number | null;
  stays: TripStay[];
}

const MILES: Record<Distance, number | null> = {
  close: 120,
  day: 500,
  anywhere: null,
};

const FUN_WORDS: Record<Fun, RegExp> = {
  mountains:
    /\b(mountains?|smok(y|ies)|ridges?|rock(y|ies)|peaks?|blue ridge|appalachian|canyons?|alpine|high country|foothills|scenic trails?)\b/,
  beach: /\b(beach(es)?|ocean|shore|coast(al)?|seaside|surf|island|sand)\b/,
  ranch:
    /\b(cattle|ranch(es|ing)?|cowboys?|cowgirls?|dude ranch|working ranch|round[- ]?up|branding|herding|western)\b/,
  clinics:
    /\b(clinics?|lessons?|instruct(ion|or)s?|training|clinician|coach(ing)?|horsemanship|dressage|jumping)\b/,
  relax:
    /\b(relax(ing|ation)?|retreat|peaceful|quiet|spa|unwind|serene|tranquil|cozy|hot tub|secluded)\b/,
};

const FUN_TITLE: Record<Fun, string> = {
  mountains: 'Mountain trails',
  beach: 'Beach rides',
  ranch: 'Ranch life',
  clinics: 'Lessons & clinics',
  relax: 'A relaxing getaway',
};

/** Which kinds of listing fit the trip. */
export function categoriesFor(a: TripAnswers): string[] {
  if (a.length === 'day') return ['day_experience', 'all_inclusive'];
  if (a.horses === 'theirs')
    return ['all_inclusive', 'day_experience', 'guest_listing'];
  if (a.horses === 'own')
    return ['horse_accommodation', 'all_inclusive', 'guest_listing'];
  return [
    'all_inclusive',
    'horse_accommodation',
    'guest_listing',
    'day_experience',
  ];
}

export function maxMilesFor(a: TripAnswers): number | null {
  if (a.distance) return MILES[a.distance];
  // A day ride is close by unless they said otherwise.
  return a.length === 'day' ? MILES.close : null;
}

/** First day of the window the rider picked, from their today. */
export function windowStart(when: When | null | undefined, today: Date): Date {
  const days: Record<When, number> = {
    now: 1,
    '1-2w': 7,
    '1-3m': 30,
    '4-6m': 120,
    '6m+': 180,
  };
  return new Date(today.getTime() + (when ? days[when] : 14) * 86_400_000);
}

const md = (iso: string) => iso.slice(5, 10);

/** Open on that day? Only seasonal listings can say no. */
export function openOn(c: Candidate, day: Date): boolean {
  if (c.availabilityType !== 'seasonally_available') return true;
  if (!c.seasonStart || !c.seasonEnd) return true;
  const iso = day.toISOString().slice(0, 10);
  if (!c.seasonRecurring) return iso >= c.seasonStart && iso <= c.seasonEnd;
  const d = md(iso);
  const s = md(c.seasonStart);
  const e = md(c.seasonEnd);
  return s <= e ? d >= s && d <= e : d >= s || d <= e;
}

export function funMatches(c: Candidate, wanted: Fun[]): Fun[] {
  const text = `${c.title} ${c.description ?? ''}`.toLowerCase();
  const themes = new Set<string>(c.traits?.themes ?? []);
  return wanted.filter((f) => themes.has(f) || FUN_WORDS[f].test(text));
}

const textOf = (c: { title: string; description: string | null }) =>
  `${c.title} ${c.description ?? ''}`.toLowerCase();

/** Welcomes kids: Claude's reading when it has one, else the words. */
export function familyFit(c: Candidate): 'yes' | 'no' | 'unknown' {
  const k = c.traits?.kidFriendly;
  if (k === 'yes' || k === 'no') return k;
  const t = textOf(c);
  if (ADULTS_ONLY.test(t)) return 'no';
  return FAMILY.test(t) ? 'yes' : 'unknown';
}

/** Riding levels the place suits; empty when it doesn't say. */
export function levelsOf(
  c: Candidate,
): Set<'beginner' | 'intermediate' | 'advanced'> {
  const lv = c.traits?.riderLevels ?? [];
  if (lv.length) return new Set(lv);
  const t = textOf(c);
  if (ALL_LEVELS.test(t))
    return new Set(['beginner', 'intermediate', 'advanced']);
  const out = new Set<'beginner' | 'intermediate' | 'advanced'>();
  if (BEGINNER.test(t)) out.add('beginner');
  if (EXPERIENCED.test(t)) out.add('advanced');
  return out;
}

export function ridesFromHere(c: Candidate): boolean {
  return c.traits?.rideFromProperty ?? RIDE_FROM_HERE.test(textOf(c));
}

export function layoverOnly(c: Candidate): boolean {
  if (c.traits && c.traits.layoverOnly !== null) return c.traits.layoverOnly;
  return LAYOVER.test(c.title.toLowerCase()) && !RIDE_FROM_HERE.test(textOf(c));
}

export function providesHorses(c: Candidate): boolean {
  return c.horsesProvided || c.traits?.horsesProvided === true;
}

/** Fun words a rider typed ("beach rides in the spring") → the same tags. */
export function funFromNotes(notes: string | null | undefined): Fun[] {
  const t = (notes ?? '').toLowerCase();
  return FUN.filter((f) => FUN_WORDS[f].test(t));
}

/** Somewhere people sleep, not just the horses. */
const LODGING = new Set(['guest_listing', 'all_inclusive']);

/** Trails you can ride from the property, or a park or forest next door. */
const RIDE_FROM_HERE =
  /\b(trails? (access|on (the )?property|from the barn|right from|out the back)|miles of (riding )?trails|ride (right )?from (the|our) (barn|property|farm)|state (park|forest)|national (forest|park)|trail ?head|horse camp)\b/;
/** Titles that are a night's layover rather than a destination. */
const LAYOVER =
  /\b(overnight|layover|lay over|stopover|rv (site|hook)|pull[- ]?through|turnout|dry lot|paddocks?|boarding|stalls?)\b/;

const FAMILY =
  /\b(famil(y|ies)|kids?|children|child[- ]friendly|all ages|youth|young riders|grandkids)\b/;
const ADULTS_ONLY = /\b(adults? only|18\+|21\+|no (kids|children))\b/;

const ALL_LEVELS =
  /\b(all (skill |riding |experience )?levels|every (skill |riding )?level|riders of all|beginners? (to|and|through) (advanced|experienced)|novice (to|and|through) (advanced|experienced)|any level)\b/;
const BEGINNER =
  /\b(beginners?|first[- ]time|novice|never ridden|no experience|gentle|kid[- ]friendly)\b/;
const EXPERIENCED =
  /\b(experienced|advanced|intermediate|fast[- ]paced|gallop\w*|canter\w*|challenging)\b/;

/** What the rider said about riding experience, theirs or their group's. */
export function skillNeeds(notes: string | null | undefined): {
  beginner: boolean;
  experienced: boolean;
} {
  const t = (notes ?? '').toLowerCase();
  return {
    beginner:
      /\b(beginners?|never ridden|first[- ]time|novice|new to (riding|horses)|green rider|not (an )?experienced|no experience)\b/.test(
        t,
      ),
    experienced:
      /\b(experienced|advanced|intermediate|ridden (for|since)|seasoned|not bored|bored)\b/.test(
        t,
      ),
  };
}

export function scoreCandidate(c: Candidate, a: TripAnswers): number {
  const wanted = [...new Set([...(a.fun ?? []), ...funFromNotes(a.notes)])];
  let score = funMatches(c, wanted).length * 4;
  if (a.horses === 'theirs' && providesHorses(c)) score += 4;
  if (a.horses === 'own' && c.listingCategory === 'horse_accommodation')
    score += 2;
  // Bringing their own horses: a ride on the host's horses is the wrong trip
  // unless the listing says guests can bring their own too.
  if (a.horses === 'own' && c.traits?.bringYourOwnHorse === false) score -= 6;
  else if (
    a.horses === 'own' &&
    providesHorses(c) &&
    c.traits?.bringYourOwnHorse !== true
  )
    score -= 4;
  if (
    a.distance === 'anywhere' &&
    (c.isPremium || c.listingCategory === 'all_inclusive')
  )
    score += 2;
  if (a.length === 'week' || a.length === 'longer') {
    if (c.listingCategory === 'all_inclusive') score += 2;
  }
  if (c.coverImage) score += 1;
  // Kids coming: places that welcome families and children.
  if (a.who === 'family') {
    const fit = familyFit(c);
    if (fit === 'yes') score += 3;
    if (fit === 'no') score -= 6;
  }
  // "I'm experienced and he's a total beginner": places that take every level.
  const need = skillNeeds(a.notes);
  if (need.beginner || need.experienced) {
    const lv = levelsOf(c);
    const beg = lv.has('beginner');
    const exp = lv.has('advanced') || lv.has('intermediate');
    if (need.beginner && need.experienced) score += beg && exp ? 4 : 0;
    else if (need.beginner && beg) score += 3;
    else if (need.experienced && exp) score += 3;
  }
  if (c.miles === null) score -= 1;
  const sleeps =
    LODGING.has(c.listingCategory ?? '') || (c.traits?.lodging.length ?? 0) > 0;
  if (sleeps && a.length && a.length !== 'day') score += 1;
  // For a real trip (not a day ride), somewhere to ride beats a place to park overnight.
  if (a.length !== 'day') {
    if (ridesFromHere(c)) score += 2;
    if (layoverOnly(c)) score -= 3;
  }
  // Closer is a little better when they want to stay close.
  if (c.miles !== null && a.distance === 'close') score -= c.miles / 100;
  else if (c.miles !== null && a.distance !== 'anywhere')
    score -= c.miles / 250;
  return score;
}

function areaOf(c: Candidate, distance: Distance | null | undefined): string {
  const st = c.state ?? c.country ?? '';
  if (distance === 'close' && c.city) return `${c.city}|${st}`;
  return st;
}

function placeLabel(
  c: Candidate,
  distance: Distance | null | undefined,
): string {
  if (distance === 'close' && c.city && c.state) return `${c.city}, ${c.state}`;
  if (c.state && c.state.length === 2) return STATE_NAMES[c.state] ?? c.state;
  return c.state ?? c.country ?? 'Somewhere new';
}

export function driveWords(
  miles: number | null,
  hauling = false,
): string | null {
  if (miles === null) return null;
  if (miles < 15) return 'right near you';
  const hours = miles / 50;
  if (hours < 1.5) return 'about an hour away';
  if (hours <= 10) return `about ${Math.round(hours)} hours away`;
  if (miles <= 1500) return `about ${Math.ceil(hours / 8)} days of driving`;
  // Nobody flies with their horses.
  return hauling ? 'a long haul' : 'a flight away';
}

const LENGTH_WORDS: Record<TripLength, string> = {
  day: 'A day of riding',
  weekend: 'A weekend away',
  week: 'A week-long trip',
  longer: 'A longer trip',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function whenWords(
  when: When | null | undefined,
  start: Date,
): string | null {
  if (!when) return null;
  if (when === 'now') return 'ready when you are';
  if (when === '1-2w') return 'in the next couple of weeks';
  const m = MONTHS[start.getUTCMonth()];
  if (when === '6m+') return `${m} or later`;
  const end = MONTHS[(start.getUTCMonth() + 2) % 12];
  return `${m} to ${end}`;
}

function whyLine(
  top: Candidate,
  stays: Candidate[],
  a: TripAnswers,
  start: Date,
): string {
  const bits: string[] = [];
  const lead = a.length ? LENGTH_WORDS[a.length] : 'A riding trip';
  const away = driveWords(top.miles, a.horses === 'own');
  bits.push(away ? `${lead}, ${away}` : lead);
  const wanted = [...new Set([...(a.fun ?? []), ...funFromNotes(a.notes)])];
  const matched = [...new Set(stays.flatMap((s) => funMatches(s, wanted)))];
  if (matched.length)
    bits.push(
      matched
        .map((f) =>
          FUN_TITLE[f]
            .toLowerCase()
            .replace('a relaxing getaway', 'time to relax'),
        )
        .join(', '),
    );
  if (a.horses === 'theirs' && stays.some((s) => providesHorses(s)))
    bits.push('horses provided');
  if (a.horses === 'own') {
    const n = a.horseCount && a.horseCount > 0 ? a.horseCount : null;
    bits.push(
      n
        ? `room for your ${n === 1 ? 'horse' : `${n} horses`}`
        : 'room for your horses',
    );
  }
  if (a.who === 'family' && stays.some((x) => familyFit(x) === 'yes'))
    bits.push('family-friendly');
  const lv = skillNeeds(a.notes);
  if (lv.beginner && lv.experienced) {
    const fits = stays.some((x) => {
      const lv = levelsOf(x);
      return (
        lv.has('beginner') && (lv.has('advanced') || lv.has('intermediate'))
      );
    });
    if (fits) bits.push('good for every riding level');
  }
  const w = whenWords(a.when, start);
  if (w) bits.push(w);
  const s = bits.join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

function titleFor(top: Candidate, a: TripAnswers, place: string): string {
  const wanted = [...new Set([...(a.fun ?? []), ...funFromNotes(a.notes)])];
  const f = funMatches(top, wanted)[0];
  let theme: string;
  if (f) theme = FUN_TITLE[f];
  else if (a.horses === 'theirs' || providesHorses(top))
    theme = 'Ride their horses';
  else if (top.listingCategory === 'all_inclusive') theme = 'Riding vacation';
  else if (top.listingCategory === 'day_experience') theme = 'A day of riding';
  else if (top.listingCategory === 'horse_accommodation')
    theme = 'Trails with your horses';
  else theme = 'A getaway';
  const joiner = a.distance === 'close' && place.includes(',') ? 'near' : 'in';
  return `${theme} ${joiner} ${place}`;
}

const toStay = (c: Candidate): TripStay => ({
  id: c.id,
  title: c.title,
  city: c.city,
  state: c.state,
  coverImage: c.coverImage,
  basePrice: c.basePrice,
  priceUnit: c.priceUnit,
  listingCategory: c.listingCategory,
  milesAway: c.miles === null ? null : Math.round(c.miles),
  horsesProvided: providesHorses(c),
  bigRigFriendly: c.bigRig,
  latitude: c.latitude ?? null,
  longitude: c.longitude ?? null,
});

/** Up to `count` trips in different places, best first, each with up to 3 stays. */
export function buildTrips(
  candidates: Candidate[],
  a: TripAnswers,
  today: Date,
  count = 3,
): TripIdea[] {
  const start = windowStart(a.when, today);
  const maxMiles = maxMilesFor(a);
  const pool = candidates
    .filter((c) => openOn(c, start))
    .filter((c) => maxMiles === null || c.miles === null || c.miles <= maxMiles)
    .map((c) => ({ c, score: scoreCandidate(c, a) }))
    .sort(
      (x, y) => y.score - x.score || (x.c.miles ?? 9e9) - (y.c.miles ?? 9e9),
    );

  const byArea = new Map<string, Candidate[]>();
  for (const { c } of pool) {
    const k = areaOf(c, a.distance);
    if (!k) continue;
    const list = byArea.get(k) ?? [];
    if (list.length < 3) list.push(c);
    byArea.set(k, list);
  }
  const trips: TripIdea[] = [];
  for (const stays of byArea.values()) {
    if (trips.length >= count * 4) break;
    // Bringing horses: the trip needs somewhere they can stay.
    if (
      a.horses === 'own' &&
      !stays.some((x) => x.listingCategory !== 'guest_listing')
    )
      continue;
    const top = stays[0];
    const place = placeLabel(top, a.distance);
    trips.push({
      title: titleFor(top, a, place),
      place,
      why: whyLine(top, stays, a, start),
      milesAway: top.miles === null ? null : Math.round(top.miles),
      stays: stays.map(toStay),
    });
  }
  // Away for a weekend or more: trips with somewhere to sleep come first.
  if (a.length && a.length !== 'day') {
    const sleeps = (t: TripIdea) =>
      t.stays.some((x) => x.listingCategory !== 'day_experience') ? 0 : 1;
    trips.sort((x, y) => sleeps(x) - sleeps(y));
  }
  return trips.slice(0, count);
}

/** "Recommend a trip", "surprise me", "where should I go?" with no place given. */
const OPEN_ENDED =
  /\b(recommend|suggest(ion)?s?|surprise me|ideas?|inspire|inspiration|where (should|can|could) (i|we) go|help me (plan|pick|find|choose)|plan (a|my|our) (trip|vacation|getaway)|don'?t know where|somewhere (fun|new|different)|what should (i|we) do|curate)\b/;

export function isOpenEnded(text: string): boolean {
  return OPEN_ENDED.test(text.toLowerCase());
}
