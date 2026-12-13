/**
 * What each tap-to-build tile turns into. One tile = one listing, filled the
 * way the full listing wizard would fill it, so the result is indistinguishable
 * from a hand-built listing and every screen that reads listings just works.
 */

export const QUICK_BUILD_KINDS = [
  'stalls',
  'paddocks',
  'pasture',
  'round_pens',
  'dry_lot',
  'trailer_parking',
  'rv_hookups',
  'camping',
  'cabin',
  'trail_rides',
  'lessons',
  'multi_day_trip',
  'other',
] as const;
export type QuickBuildKind = (typeof QUICK_BUILD_KINDS)[number];

/** For "something not listed": which family it belongs to. */
export const QUICK_BUILD_OTHER_FOR = [
  'horses',
  'riders',
  'experience',
] as const;
export type QuickBuildOtherFor = (typeof QUICK_BUILD_OTHER_FOR)[number];

/** Extras a host can tick on the per-item card. Keys match the listing's amenities JSON. */
export const QUICK_BUILD_EXTRAS = {
  water: 'Water',
  shavings: 'Shavings',
  hay: 'Hay',
  turnout: 'Turnout',
  washRack: 'Wash rack',
  nightLighting: 'Night lighting',
  electric: 'Electric hookup',
  amp30: '30-amp electric',
  amp50: '50-amp electric',
  sewer: 'Sewer hookup',
  dumpStation: 'Dump station',
  bigRigFriendly: 'Big-rig friendly',
  wifi: 'Wi-Fi',
  bathroom: 'Bathroom access',
  showers: 'Showers',
  kitchen: 'Kitchen',
  horseProvided: 'Horse provided',
  guide: 'Guide included',
  meals: 'Meals included',
  lodging: 'Lodging included',
} as const;
export type QuickBuildExtra = keyof typeof QUICK_BUILD_EXTRAS;

/**
 * Where each extra lands in the listing's amenities, using the listing wizard's
 * own keys wherever one exists so the app shows them like any other listing.
 */
function amenityKey(
  extra: QuickBuildExtra,
  category: string,
  subType: string | null,
): string {
  switch (extra) {
    case 'water':
      if (category === 'horse_accommodation') return 'waterAvailable';
      return subType === 'rv_trailer' ? 'waterHookup' : 'potableWater';
    case 'shavings':
      return 'shavingsIncluded';
    case 'amp30':
      return 'electric30Amp';
    case 'amp50':
      return 'electric50Amp';
    case 'sewer':
      return 'sewerHookup';
    case 'showers':
      return 'showerAccess';
    case 'bathroom':
      return 'sharedBathroom';
    case 'kitchen':
      return 'kitchenEnabled';
    case 'guide':
      return 'guideIncluded';
    case 'meals':
      return 'mealsIncluded';
    default:
      return extra;
  }
}

export const EXPERIENCE_DURATIONS = [
  'under_1_hour',
  '1_to_3_hours',
  'half_day',
  'full_day',
  'multi_day_non_overnight',
] as const;
export type ExperienceDuration = (typeof EXPERIENCE_DURATIONS)[number];

const DURATION_WORDS: Record<ExperienceDuration, string> = {
  under_1_hour: 'under an hour',
  '1_to_3_hours': 'about 1–3 hours',
  half_day: 'a half day',
  full_day: 'a full day',
  multi_day_non_overnight: 'several days (no overnight)',
};

/** The "we set these up for you" answers — one set for the whole farm. */
export interface QuickBuildFarmSettings {
  checkIn?: 'anytime' | 'after_2pm' | '3_to_8pm' | 'by_arrangement';
  checkOut?: 'flexible' | '10am' | '11am' | 'noon';
  parking?: 'pull_through' | 'back_in' | 'both';
  maxTrailerFt?: number;
  paperwork?: 'coggins' | 'coggins_health' | 'none';
  quietHours?: '10pm_7am' | '9pm_6am' | 'none';
  cancellation?: 'flexible' | 'moderate' | 'strict';
  /** Prices for extras riders can buy; omitted means not offered. */
  hayPerBale?: number;
  shavingsPerBag?: number;
  feedPerDay?: number;
}

export interface QuickBuildItemInput {
  kind: QuickBuildKind;
  /** How many can be booked at once: stalls, paddocks, RV sites… Experiences ignore it. */
  count?: number;
  /** Per horse / per site / per person, by kind — see `priceUnit`. */
  price: number;
  extras?: QuickBuildExtra[];
  /** Overrides the written title. */
  title?: string;
  /** The host's own words; we build on them instead of replacing them. */
  notes?: string;
  /** Cabin / guest house sleeping capacity. */
  sleeps?: number;
  /** Multi-day trips. */
  nights?: number;
  /** Rides, lessons and clinics. */
  duration?: ExperienceDuration;
  /** Only for `kind: 'other'`. */
  otherFor?: QuickBuildOtherFor;
  otherName?: string;
}

export interface QuickBuildContext {
  farmName: string;
  /** "York, PA", or empty. */
  place: string;
}

interface KindSpec {
  noun: (n: number) => string;
  title: string;
  category:
    | 'horse_accommodation'
    | 'guest_listing'
    | 'day_experience'
    | 'all_inclusive';
  subType: string | null;
  horseSpace?: string;
  propertyType?: string;
  experienceType?: string;
  pricing: 'perHorse' | 'perRig' | 'perNight' | 'flatRatePerPerson';
  lead: (count: number, ctx: QuickBuildContext) => string;
}

const plural = (one: string, many: string) => (n: number) =>
  n === 1 ? one : many;
const at = (ctx: QuickBuildContext) =>
  ctx.farmName ? ` at ${ctx.farmName}` : '';
const inPlace = (ctx: QuickBuildContext) =>
  ctx.place ? ` in ${ctx.place}` : '';

const SPECS: Record<Exclude<QuickBuildKind, 'other'>, KindSpec> = {
  stalls: {
    noun: plural('stall', 'stalls'),
    title: 'Bedded Overnight Stalls',
    category: 'horse_accommodation',
    subType: 'horse_layover',
    horseSpace: 'stalls',
    pricing: 'perHorse',
    lead: (n, c) =>
      `${n} ${n === 1 ? 'stall' : 'stalls'} for an easy overnight layover${at(c)}${inPlace(c)}.`,
  },
  paddocks: {
    noun: plural('paddock', 'paddocks'),
    title: 'Overnight Paddocks',
    category: 'horse_accommodation',
    subType: 'horse_layover',
    horseSpace: 'paddock_pen',
    pricing: 'perHorse',
    lead: (n, c) =>
      `${n} fenced ${n === 1 ? 'paddock' : 'paddocks'} where traveling horses can stretch their legs overnight${at(c)}${inPlace(c)}.`,
  },
  pasture: {
    noun: plural('pasture', 'pastures'),
    title: 'Overnight Pasture',
    category: 'horse_accommodation',
    subType: 'horse_layover',
    horseSpace: 'pasture',
    pricing: 'perHorse',
    lead: (n, c) =>
      `Open pasture turnout for horses on the road${at(c)}${inPlace(c)}${n > 1 ? `, with ${n} pastures` : ''}.`,
  },
  round_pens: {
    noun: plural('round pen', 'round pens'),
    title: 'Overnight Round Pens',
    category: 'horse_accommodation',
    subType: 'horse_layover',
    horseSpace: 'round_pen',
    pricing: 'perHorse',
    lead: (n, c) =>
      `${n} ${n === 1 ? 'round pen' : 'round pens'} for a safe overnight stop${at(c)}${inPlace(c)}.`,
  },
  dry_lot: {
    noun: plural('dry lot', 'dry lots'),
    title: 'Dry Lot Turnout',
    category: 'horse_accommodation',
    subType: 'horse_layover',
    horseSpace: 'dry_lot',
    pricing: 'perHorse',
    lead: (n, c) =>
      `${n} fenced dry ${n === 1 ? 'lot' : 'lots'} for traveling horses${at(c)}${inPlace(c)}.`,
  },
  trailer_parking: {
    noun: plural('rig spot', 'rig spots'),
    title: 'Trailer Parking',
    category: 'horse_accommodation',
    subType: 'horse_layover',
    horseSpace: 'trailer_parking_only',
    pricing: 'perRig',
    lead: (n, c) =>
      `Room for ${n} ${n === 1 ? 'rig' : 'rigs'} to park for the night${at(c)}${inPlace(c)}.`,
  },
  rv_hookups: {
    noun: plural('RV site', 'RV sites'),
    title: 'RV Sites with Hookups',
    category: 'guest_listing',
    subType: 'rv_trailer',
    propertyType: 'rv_spot',
    pricing: 'perNight',
    lead: (n, c) =>
      `${n} RV ${n === 1 ? 'site' : 'sites'} with hookups, close to your horses${at(c)}${inPlace(c)}.`,
  },
  camping: {
    noun: plural('campsite', 'campsites'),
    title: 'Camping by the Barn',
    category: 'guest_listing',
    subType: 'dry_camping',
    propertyType: 'tent_site',
    pricing: 'perNight',
    lead: (n, c) =>
      `${n} ${n === 1 ? 'spot' : 'spots'} to camp beside your trailer${at(c)}${inPlace(c)}.`,
  },
  cabin: {
    noun: plural('cabin', 'cabins'),
    title: 'Guest Cabin',
    category: 'guest_listing',
    subType: 'private_cabin',
    propertyType: 'cabin',
    pricing: 'perNight',
    lead: (_n, c) =>
      `A comfortable bed indoors after a long day on the road${at(c)}${inPlace(c)}.`,
  },
  trail_rides: {
    noun: plural('ride', 'rides'),
    title: 'Trail Ride',
    category: 'day_experience',
    subType: 'single_day_experience',
    experienceType: 'trail_ride',
    pricing: 'flatRatePerPerson',
    lead: (_n, c) => `Saddle up for a trail ride${at(c)}${inPlace(c)}.`,
  },
  lessons: {
    noun: plural('lesson', 'lessons'),
    title: 'Riding Lessons',
    category: 'day_experience',
    subType: 'single_day_experience',
    experienceType: 'lesson_training',
    pricing: 'flatRatePerPerson',
    lead: (_n, c) => `Riding lessons and training${at(c)}${inPlace(c)}.`,
  },
  multi_day_trip: {
    noun: plural('trip', 'trips'),
    title: 'Multi-Day Riding Trip',
    category: 'all_inclusive',
    subType: 'multi_day_experience',
    pricing: 'flatRatePerPerson',
    lead: (_n, c) => `A multi-day riding trip${at(c)}${inPlace(c)}.`,
  },
};

/** What the price is per, in words, for the preview and descriptions. */
export function priceUnit(
  kind: QuickBuildKind,
  otherFor?: QuickBuildOtherFor,
): string {
  const spec = resolveSpec(kind, otherFor);
  switch (spec.pricing) {
    case 'perHorse':
      return 'per horse, per night';
    case 'perRig':
      return 'per rig, per night';
    case 'perNight':
      return 'per night';
    default:
      return 'per person';
  }
}

function resolveSpec(
  kind: QuickBuildKind,
  otherFor?: QuickBuildOtherFor,
): KindSpec {
  if (kind !== 'other') return SPECS[kind];
  if (otherFor === 'riders') {
    return {
      ...SPECS.cabin,
      title: 'Stay',
      subType: 'entire_house',
      propertyType: 'guest_house',
    };
  }
  if (otherFor === 'experience') {
    return {
      ...SPECS.trail_rides,
      title: 'Experience',
      experienceType: 'other',
    };
  }
  return { ...SPECS.stalls, title: 'Horse Stay', horseSpace: 'other' };
}

function clampCount(n: unknown, fallback = 1): number {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, 500) : fallback;
}

function listExtras(extras: QuickBuildExtra[]): string {
  const words = extras
    .map((e) => QUICK_BUILD_EXTRAS[e]?.toLowerCase())
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The listing fields for one tile, ready for `PropertiesService.update`. */
export function buildListingFields(
  item: QuickBuildItemInput,
  ctx: QuickBuildContext,
): Record<string, unknown> {
  const spec = resolveSpec(item.kind, item.otherFor);
  const count = clampCount(item.count);
  const price = Math.round(Number(item.price) * 100) / 100;
  const extras = (item.extras ?? []).filter((e) => e in QUICK_BUILD_EXTRAS);

  const otherName = item.kind === 'other' ? item.otherName?.trim() : '';
  const title =
    item.title?.trim() ||
    (otherName ? otherName : spec.title) +
      (ctx.farmName ? ` at ${ctx.farmName}` : '');

  const included = listExtras(extras);
  const durationLine =
    spec.category === 'day_experience' && item.duration
      ? `Plan on ${DURATION_WORDS[item.duration]}.`
      : '';
  const parts = [
    otherName
      ? `${otherName}${at(ctx)}${inPlace(ctx)}.`
      : spec.lead(count, ctx),
    durationLine,
    included ? `Included: ${included}.` : '',
    item.notes?.trim() ?? '',
    'Book and message the host right here in RideJoy.',
  ].filter(Boolean);
  const description = parts.join('\n\n');

  const amenities: Record<string, unknown> = Object.fromEntries(
    extras.map((e) => [amenityKey(e, spec.category, spec.subType), true]),
  );
  if (spec.experienceType) {
    amenities.experienceType = spec.experienceType;
    if (spec.experienceType === 'other' && otherName)
      amenities.experienceTypeOther = otherName;
    amenities.experienceDuration = item.duration ?? '1_to_3_hours';
  }
  if (spec.category === 'all_inclusive') {
    const nights = clampCount(item.nights, 3);
    amenities.overnightNights = nights;
    amenities.totalDays = nights + 1;
  }

  const pricing: Record<string, unknown> = {
    [`${spec.pricing}Enabled`]: true,
    [spec.pricing]: price,
  };
  if (spec.pricing !== 'flatRatePerPerson') pricing.minimumStay = 'no_minimum';

  const fields: Record<string, unknown> = {
    title: title.slice(0, 120),
    description,
    listingCategory: spec.category,
    listingSubType: spec.subType ?? undefined,
    availabilityType: 'always_available',
    pricing,
    amenities,
    basePrice: price,
    currency: 'USD',
  };

  if (spec.category === 'horse_accommodation') {
    fields.horseSpace =
      item.kind === 'other' && otherName
        ? otherName.slice(0, 60)
        : spec.horseSpace;
    fields.unitsTotal = count;
    fields.numberOfHorses = count;
    fields.numberOfStalls = spec.horseSpace === 'stalls' ? count : 0;
    fields.numberOfPaddocks = spec.horseSpace === 'paddock_pen' ? count : 0;
    fields.numberOfRigs =
      spec.horseSpace === 'trailer_parking_only' ? count : 1;
    fields.privacyMode = 'private_horse_spaces';
  } else if (spec.category === 'guest_listing') {
    fields.propertyType = spec.propertyType;
    fields.unitsTotal =
      spec.subType === 'private_cabin' || spec.subType === 'entire_house'
        ? 1
        : count;
    const sleeps = clampCount(
      item.sleeps,
      spec.subType === 'private_cabin' || spec.subType === 'entire_house'
        ? 2
        : 4,
    );
    fields.guestCapacity = sleeps;
    fields.numberOfRigs =
      spec.subType === 'rv_trailer' || spec.subType === 'dry_camping'
        ? count
        : 1;
    fields.privacyMode = 'completely_private';
  } else {
    fields.unitsTotal = 1;
    fields.guestCapacity = clampCount(item.sleeps, 6);
  }
  return fields;
}

/** Which of the wizard's photo buckets a listing's photos go in. */
export function photoBucket(
  category: string,
): 'horseFacilityPhotos' | 'guestPhotos' | 'ridingPhotos' {
  if (category === 'horse_accommodation') return 'horseFacilityPhotos';
  if (category === 'guest_listing') return 'guestPhotos';
  return 'ridingPhotos';
}

const CHECK_IN: Record<
  NonNullable<QuickBuildFarmSettings['checkIn']>,
  Record<string, string>
> = {
  anytime: { arrivalType: 'flexible' },
  by_arrangement: {
    arrivalType: 'flexible',
    arrivalAdditionalInstructions:
      'Arrival time by arrangement with your host.',
  },
  after_2pm: { arrivalType: 'after', arrivalAfterTime: '14:00' },
  '3_to_8pm': {
    arrivalType: 'between',
    arrivalBetweenStart: '15:00',
    arrivalBetweenEnd: '20:00',
  },
};
const CHECK_OUT: Record<
  NonNullable<QuickBuildFarmSettings['checkOut']>,
  Record<string, string>
> = {
  flexible: { checkoutType: 'flexible' },
  '10am': { checkoutType: 'must_checkout_by', checkoutByTime: '10:00' },
  '11am': { checkoutType: 'must_checkout_by', checkoutByTime: '11:00' },
  noon: { checkoutType: 'must_checkout_by', checkoutByTime: '12:00' },
};

/**
 * The farm-wide answers, as listing fields — the same keys the full listing
 * editor writes for arrival, check-out, parking, rules, add-ons and
 * cancellation. Merged into every listing the builder creates.
 */
export function farmSettingsFields(
  farm: QuickBuildFarmSettings | undefined,
  category: string,
): Record<string, unknown> {
  if (!farm) return {};
  const out: Record<string, unknown> = {};
  if (farm.checkIn) out.checkinInstructions = CHECK_IN[farm.checkIn];
  if (farm.checkOut) out.checkoutInstructions = CHECK_OUT[farm.checkOut];
  if (farm.parking) out.parkingType = farm.parking;
  if (farm.maxTrailerFt) out.maxTrailerLength = String(farm.maxTrailerFt);
  if (farm.cancellation) out.cancellationPreset = farm.cancellation;

  const quickRules: Record<string, unknown> = {
    informHostBeforeHeadingOut: true,
    parkInAssignedAreasOnly: true,
    noRidingAfterDark: true,
  };
  if (farm.quietHours === 'none') {
    quickRules.quietHours = false;
  } else if (farm.quietHours) {
    const late = farm.quietHours === '10pm_7am';
    quickRules.quietHours = true;
    quickRules.quietHoursStart = late ? '22:00' : '21:00';
    quickRules.quietHoursEnd = late ? '07:00' : '06:00';
  }
  const notes =
    farm.paperwork === 'coggins'
      ? 'Current Coggins required for every horse.'
      : farm.paperwork === 'coggins_health'
        ? 'Current Coggins and a health certificate (out-of-state horses) required.'
        : '';
  out.rules = {
    quick_rules: quickRules,
    ...(farm.paperwork
      ? { cogginsRequired: farm.paperwork === 'none' ? 'no' : 'yes' }
      : {}),
    ...(notes ? { additional_notes: notes } : {}),
  };

  // Extras for sale only make sense where horses stay.
  if (category === 'horse_accommodation') {
    const pricing: Record<string, unknown> = { cleaningFeeEnabled: false };
    const addOns: Record<string, number> = {};
    if (farm.hayPerBale) {
      Object.assign(pricing, {
        hayBaleEnabled: true,
        hayBaleFee: farm.hayPerBale,
      });
      addOns.hayBale = farm.hayPerBale;
    }
    if (farm.shavingsPerBag) {
      Object.assign(pricing, {
        shavingsEnabled: true,
        shavingsFee: farm.shavingsPerBag,
      });
      addOns.shavings = farm.shavingsPerBag;
    }
    if (farm.feedPerDay) {
      Object.assign(pricing, { feedEnabled: true, feedFee: farm.feedPerDay });
      addOns.feed = farm.feedPerDay;
    }
    pricing.add_ons = addOns;
    out.pricing = pricing;
  }
  return out;
}
