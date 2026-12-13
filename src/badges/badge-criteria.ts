/**
 * Machine-readable badge earning rules.
 *
 * Each badge row carries a `criteria` JSONB whose `kind` selects the evaluator
 * strategy in {@link ../badges/badges.service.ts BadgesService}. Adding a new
 * badge is data-only when it reuses an existing `kind`; a genuinely new rule
 * shape means adding one `kind` here + one branch in the evaluator — nothing
 * else in the engine, award flow, triggers, or API changes.
 *
 * NOTE: Several kinds are defined but not yet evaluated because the data they
 * need doesn't exist yet (activity taxonomy on listings, referral tracking,
 * trip mileage, availability/response metrics, park contributions). Those
 * badges are seeded `is_active = false`; flip them on once the evaluator
 * branch + source data land. See `scripts/seed-badges.ts` for which is which.
 */

export const BadgeAudience = {
  traveler: 'traveler',
  host: 'host',
  both: 'both',
} as const;
export type BadgeAudience = (typeof BadgeAudience)[keyof typeof BadgeAudience];

// ─── Computable today (evaluator implemented) ────────────────────────────────

/** Count of published reviews authored by the user (review = journal entry). */
export interface ReviewCountCriteria {
  kind: 'review_count';
  threshold: number;
}

/** Number of distinct US states across the user's completed stays (as traveler). */
export interface UniqueStatesCriteria {
  kind: 'unique_states';
  threshold: number;
}

/**
 * Number of distinct home states among travelers a host has welcomed
 * (completed bookings on the host's properties, traveler `location_state`).
 * Powers the host hospitality ladder (Porch Light On → Great American Host).
 */
export interface UniqueGuestStatesCriteria {
  kind: 'unique_guest_states';
  threshold: number;
}

/** Completed stays whose check-in falls on a weekend (Sat/Sun). */
export interface WeekendStaysCriteria {
  kind: 'weekend_stays';
  threshold: number;
}

/**
 * Average rating the user has *received* stays at/above `threshold`, once they
 * have at least `minRatings` ratings. Powers "Host Favorite" (traveler) and
 * "Guest Favorite" (host). `windowMonths` restricts the average to a rolling
 * window (e.g. 12 = client's "rolling 12 months"); omitted = all-time.
 */
export interface ReceivedRatingAverageCriteria {
  kind: 'received_rating_average';
  threshold: number;
  minRatings: number;
  windowMonths?: number;
}

/**
 * Account is at least `threshold` full years old (users.created_at). Powers
 * the 1 / 5 / 10 year anniversary badges. Time-based: awarded when the user's
 * badges are next evaluated (badge screen open, review, booking completion).
 */
export interface AccountAgeYearsCriteria {
  kind: 'account_age_years';
  threshold: number;
}

/**
 * Signed up within the founder window. `endsAt` null = window still open, so
 * every existing user earns it; set the ISO date at full launch to close it.
 */
export interface SignupWindowCriteria {
  kind: 'signup_window';
  /** ISO date; null = still open. */
  endsAt: string | null;
}

// ─── Awaiting client data / features (no evaluator yet) ──────────────────────

/**
 * Count of completed stays matching an activity label (traveler side). Blocked
 * until listings carry a structured activity/experience taxonomy (river riding,
 * beach riding, orienteering, advanced riding, camping, boondocking, trail,
 * bucket list). `activity` is the tag we'll match once it exists.
 */
export interface CompletedStayCountCriteria {
  kind: 'completed_stay_count';
  threshold: number;
  activity: string;
}

/**
 * Host offers a stay/experience with this activity tag on at least one active
 * property (host side of the activity badges + amenity badges like farrier/vet
 * recommendations and obstacle challenges). Blocked on the same activity
 * taxonomy as `completed_stay_count`.
 */
export interface HostActivityOfferingCriteria {
  kind: 'host_activity_offering';
  activity: string;
}

/** Host has at least `threshold` miles of trails available to travelers. Blocked until trail mileage is captured on properties. */
export interface HostTrailMilesCriteria {
  kind: 'host_trail_miles';
  threshold: number;
}

/** Host property sits at/above `threshold` feet elevation. Blocked until elevation is captured on properties. */
export interface PropertyElevationCriteria {
  kind: 'property_elevation_ft';
  threshold: number;
}

/** Host property is within `threshold` miles of a National Park. Computable later via the PostGIS parks boundaries + property lat/lng. */
export interface NearNationalParkCriteria {
  kind: 'near_national_park_miles';
  threshold: number;
}

/**
 * Open Door ladder: rolling-12-month availability days + acceptance rate +
 * response time. Blocked until availability-days and response-time metrics are
 * defined (acceptance rate is derivable from request bookings today).
 */
export interface OpenDoorCriteria {
  kind: 'open_door';
  minAvailableDays: number;
  /** 0..1, e.g. 0.75 = 75% acceptance. */
  minAcceptanceRate: number;
  maxResponseHours: number;
}

/** Community contributions (reviews/updates) to state or national parks. Blocked until park contributions exist as a feature. */
export interface ParkContributionCountCriteria {
  kind: 'park_contribution_count';
  threshold: number;
}

/** Temporary badge shown on the user's birthday. Blocked until badges support an expiry/temporary display window. */
export interface BirthdayCriteria {
  kind: 'birthday';
}

/** Times the user has invited a friend. Blocked until referral tracking exists. */
export interface InviteCountCriteria {
  kind: 'invite_count';
  threshold: number;
}

/** Combined miles travelled across booked trips. Blocked until we compute trip distance. */
export interface MilesTotalCriteria {
  kind: 'miles_total';
  threshold: number;
}

/** Admin-awarded only — no automatic evaluation (nominations, partner programs, qualifications, self-identification). */
export interface ManualCriteria {
  kind: 'manual';
}

export type BadgeCriteria =
  | ReviewCountCriteria
  | UniqueStatesCriteria
  | UniqueGuestStatesCriteria
  | WeekendStaysCriteria
  | ReceivedRatingAverageCriteria
  | AccountAgeYearsCriteria
  | SignupWindowCriteria
  | CompletedStayCountCriteria
  | HostActivityOfferingCriteria
  | HostTrailMilesCriteria
  | PropertyElevationCriteria
  | NearNationalParkCriteria
  | OpenDoorCriteria
  | ParkContributionCountCriteria
  | BirthdayCriteria
  | InviteCountCriteria
  | MilesTotalCriteria
  | ManualCriteria;

/** Criteria kinds the evaluator can compute today. */
export const EVALUATABLE_KINDS = new Set<BadgeCriteria['kind']>([
  'review_count',
  'unique_states',
  'unique_guest_states',
  'weekend_stays',
  'received_rating_average',
  'account_age_years',
  'signup_window',
]);
