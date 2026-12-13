// US state / territory code ↔ full-name mapping.
//
// Parks store the 2-letter codes the NPS API returns (e.g. "WI"). These helpers
// expand codes to full names for API responses and let callers filter by either
// a code ("WI") or a full name ("Wisconsin") interchangeably.

export const US_STATE_NAMES: Record<string, string> = {
  AL: 'Alabama',
  AK: 'Alaska',
  AZ: 'Arizona',
  AR: 'Arkansas',
  CA: 'California',
  CO: 'Colorado',
  CT: 'Connecticut',
  DE: 'Delaware',
  DC: 'District of Columbia',
  FL: 'Florida',
  GA: 'Georgia',
  HI: 'Hawaii',
  ID: 'Idaho',
  IL: 'Illinois',
  IN: 'Indiana',
  IA: 'Iowa',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  ME: 'Maine',
  MD: 'Maryland',
  MA: 'Massachusetts',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  MO: 'Missouri',
  MT: 'Montana',
  NE: 'Nebraska',
  NV: 'Nevada',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  NC: 'North Carolina',
  ND: 'North Dakota',
  OH: 'Ohio',
  OK: 'Oklahoma',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  UT: 'Utah',
  VT: 'Vermont',
  VA: 'Virginia',
  WA: 'Washington',
  WV: 'West Virginia',
  WI: 'Wisconsin',
  WY: 'Wyoming',
  // Territories the NPS API can return
  AS: 'American Samoa',
  GU: 'Guam',
  MP: 'Northern Mariana Islands',
  PR: 'Puerto Rico',
  VI: 'U.S. Virgin Islands',
};

/** Lowercase letters only, so "New York", "new-york" and "newyork" compare equal. */
function squashState(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, '');
}

// Reverse lookup: squashed code or full name → code ("ny" / "newyork" → "NY").
const SQUASHED_TO_CODE: Record<string, string> = Object.entries(US_STATE_NAMES).reduce(
  (acc, [code, name]) => {
    acc[squashState(code)] = code;
    acc[squashState(name)] = code;
    return acc;
  },
  {} as Record<string, string>,
);

/**
 * The 2-letter code for a state written any way — code or full name, any
 * case, spacing or punctuation ("NY", "new york", "newyork", "New-York") —
 * or null when the input isn't a US state or territory.
 */
export function findStateCode(value: string | null | undefined): string | null {
  if (!value) return null;
  return SQUASHED_TO_CODE[squashState(value)] ?? null;
}

const COUNTRY_SUFFIXES = new Set(['us', 'usa', 'unitedstates', 'unitedstatesofamerica']);

/**
 * Codes of the states whose code or name starts with `prefix` ("colo" → CO,
 * "new" → NH, NJ, NM, NY), matched the way `findStateCode` matches.
 */
function stateCodesStartingWith(prefix: string): string[] {
  const p = squashState(prefix);
  if (!p) return [];
  return Object.entries(US_STATE_NAMES)
    .filter(([code, name]) => squashState(code).startsWith(p) || squashState(name).startsWith(p))
    .map(([code]) => code);
}

/**
 * Splits search-box text written as "place, state" — what the app's location
 * picker sends ("Craig, Colorado", "Lorena, TX", "Ocala, FL, USA") — into the
 * place and the state codes it can mean. A trailing country is dropped first.
 *
 * The app searches as the user types, so the state is often half-written
 * ("craig, colo"): a part that starts one or more state names matches all of
 * them. Text with no comma-separated state comes back whole with
 * `stateCodes: null`, so the caller searches it exactly as before.
 */
export function parsePlaceQuery(text: string): { place: string; stateCodes: string[] | null } {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  while (parts.length > 1 && COUNTRY_SUFFIXES.has(squashState(parts[parts.length - 1]))) {
    parts.pop();
  }
  if (parts.length < 2) return splitTrailingState(parts.join(', '));

  const last = parts[parts.length - 1];
  const exact = findStateCode(last);
  const stateCodes = exact ? [exact] : stateCodesStartingWith(last);
  if (!stateCodes.length) return { place: parts.join(', '), stateCodes: null };

  parts.pop();
  return { place: parts.join(', '), stateCodes };
}

/**
 * Two-letter codes that are also everyday words. Without a comma they only
 * count as a state when typed in capitals ("Palermo ME", not "come see me").
 */
const WORDLIKE_STATE_CODES = new Set(['IN', 'OR', 'ME', 'OH', 'HI', 'OK']);

/**
 * "Ocala FL", "Palermo Maine", "lexington kentucky", "Santa Fe New Mexico":
 * a place followed by a full state name or code with no comma. Only an exact
 * state at the end counts, and something must come before it, so "New York"
 * or "Kentucky Horse Park" stay whole.
 */
function splitTrailingState(text: string): { place: string; stateCodes: string[] | null } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (const n of [3, 2, 1]) {
    if (words.length <= n) continue;
    const tail = words.slice(-n).join(' ');
    const code = findStateCode(tail);
    if (!code) continue;
    if (n === 1 && tail.length === 2 && WORDLIKE_STATE_CODES.has(code) && tail !== code) {
      continue;
    }
    return { place: words.slice(0, -n).join(' '), stateCodes: [code] };
  }
  return { place: text.trim(), stateCodes: null };
}

/** True when the input is a bare 2-letter state code ("NY", " or ") rather than a name. */
export function isStateCodeInput(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length === 2 && !!US_STATE_NAMES[trimmed.toUpperCase()];
}

/** Expands state codes to full names, e.g. ["WI"] → ["Wisconsin"]. Unknown codes pass through unchanged. */
export function stateNamesFor(codes: string[] | null | undefined): string[] {
  if (!codes?.length) return [];
  return codes.map((code) => US_STATE_NAMES[code?.toUpperCase?.()] ?? code);
}

/**
 * Normalizes a single state input — a code ("wi", "WI") or a full name in any
 * case or spacing ("Wisconsin", "new york", "newyork") — to its 2-letter
 * uppercase code. Returns the trimmed/uppercased input unchanged if it matches
 * neither (so unknown values simply don't match any park rather than throwing).
 */
export function toStateCode(value: string): string {
  return findStateCode(value) ?? value.trim().toUpperCase();
}

/** Normalizes a list of state inputs (codes or full names) to unique uppercase codes. */
export function toStateCodes(values: string[]): string[] {
  return [...new Set(values.map(toStateCode))];
}
