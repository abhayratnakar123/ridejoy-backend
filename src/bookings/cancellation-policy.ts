/**
 * Cancellation-policy refund engine.
 *
 * Pure functions — no Nest, no repositories, no clock beyond an injectable
 * `now`. Both `BookingsService` (when a traveler cancels) and the admin
 * adjudication service (when an admin decides a refund) evaluate policy
 * through here, so the number the admin is shown as a suggestion is computed
 * by exactly the code that would otherwise have moved the money.
 *
 * Two policy modes:
 *
 *   preset — the `flexible | moderate | strict` windows. All-or-nothing, and
 *     the behaviour for every listing that has not opted in, so they are
 *     reproduced here verbatim from the original
 *     `BookingsService.calculateRefundAmountCents`.
 *
 *   custom — a host-authored, admin-approved ladder of tiers on
 *     `cancellation_policies`. Tiers produce a *suggestion* only:
 *     `requiresAdjudication` is true, and an admin decides the real amount.
 *     Nothing here moves money.
 *
 * A policy can be attached at two levels — the host's account-wide default and
 * a per-listing override — and a booking freezes whichever won into its own
 * snapshot. `resolveEffectivePolicy` below walks that whole chain.
 */

/**
 * The three RideJoy windows. Exported so the DTO validator and the listing
 * wizard's options both read the same list `computeRefundCents` switches on —
 * otherwise a fourth preset can be accepted by validation and then silently
 * full-refund through the engine's default arm.
 */
export const CANCELLATION_PRESETS = ['flexible', 'moderate', 'strict'] as const;
export type CancellationPreset = (typeof CANCELLATION_PRESETS)[number];

/** One rung of a custom policy: "cancel this far out, get this much back". */
export interface CancellationTier {
  /** Days before check-in this rung starts applying. */
  daysBefore: number;
  /** Percentage of the booking total refunded at this rung, 0-100. */
  refundPercent: number;
}

/**
 * The policy actually in force for one booking, after resolving the snapshot /
 * live-policy / rules precedence. Deposits are cents in both arms — the
 * `rules` arm converts from its dollars representation during resolution, so
 * nothing downstream has to remember the unit mismatch.
 */
export type EffectivePolicy =
  | {
      mode: 'preset';
      preset: string;
      nonRefundableDepositCents: number;
    }
  | {
      mode: 'custom';
      policyId: string | null;
      version: number | null;
      tiers: CancellationTier[];
      notes: string | null;
      nonRefundableDepositCents: number;
    };

/** What the engine decided, and why. */
export interface RefundOutcome {
  /** Cents to refund. On a custom policy this is a suggestion, not a decision. */
  refundCents: number;
  /** True when an admin must decide before any money moves. */
  requiresAdjudication: boolean;
  /** The tier that produced `refundCents`, for showing the admin its reasoning. */
  matchedTier: CancellationTier | null;
}

/**
 * Whole days from today to check-in.
 *
 * Both sides are floored to local midnight before subtracting, so this counts
 * calendar days rather than elapsed hours — a booking checking in tomorrow is
 * 1 regardless of the time of day the traveler cancels. Carried over verbatim
 * from the original calculator, including its dependence on the server's
 * timezone.
 */
export function daysUntilCheckIn(checkInDate: string, now?: Date): number {
  const today = now ? new Date(now) : new Date();
  today.setHours(0, 0, 0, 0);
  const checkIn = new Date(checkInDate);
  checkIn.setHours(0, 0, 0, 0);
  return Math.round(
    (checkIn.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );
}

/**
 * Reads the deposit out of a `properties.rules` blob.
 *
 * `nonRefundableDeposit` is the on/off toggle; the amount lives in
 * `nonRefundableDepositAmount` and is denominated in DOLLARS there, unlike
 * every other money value in the system. Converted to cents here so it never
 * escapes this file in dollars.
 *
 * The toggle key is also accepted as the amount. Every listing on the platform
 * wrote the dollar figure straight into `nonRefundableDeposit` and left the
 * amount key absent, so the strict reading returned `Number(undefined) || 0`
 * and silently valued every deposit at nothing. Migration 1786500000000
 * repairs the stored rows; this tolerance is what stops a client writing them
 * that way again from re-breaking it.
 *
 * Exported because the cancellation-policies module needs the identical answer
 * when seeding a policy row — it had its own copy of this logic, which is
 * exactly how the two could have drifted.
 */
export function depositCentsFromRules(rules: Record<string, unknown>): number {
  const toggle = rules['nonRefundableDeposit'];
  if (!toggle) return 0;

  const explicit = Number(rules['nonRefundableDepositAmount']);
  const depositDollars = Number.isFinite(explicit)
    ? explicit
    : // The toggle is carrying the amount.
      Number(toggle) || 0;

  return Math.round(Math.max(0, depositDollars) * 100);
}

/**
 * Narrows a stored snapshot back into an `EffectivePolicy`.
 *
 * Snapshots are written by us at booking time, but they live in jsonb and
 * survive redeploys, so everything is re-validated rather than trusted: a
 * custom snapshot missing its tiers is treated as unusable and resolution
 * falls through to the next source.
 */
function policyFromSnapshot(snapshot: unknown): EffectivePolicy | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const snap = snapshot as Record<string, any>;
  const deposit = Number(snap['nonRefundableDepositCents']) || 0;

  if (snap['mode'] === 'custom') {
    const tiers = normalizeTiers(snap['tiers']);
    if (tiers.length === 0) return null;
    return {
      mode: 'custom',
      policyId: typeof snap['policyId'] === 'string' ? snap['policyId'] : null,
      version: Number.isFinite(snap['version'])
        ? Number(snap['version'])
        : null,
      tiers,
      notes: typeof snap['notes'] === 'string' ? snap['notes'] : null,
      nonRefundableDepositCents: Math.max(0, deposit),
    };
  }

  if (snap['mode'] === 'preset') {
    return {
      mode: 'preset',
      preset: typeof snap['preset'] === 'string' ? snap['preset'] : 'flexible',
      nonRefundableDepositCents: Math.max(0, deposit),
    };
  }

  return null;
}

/**
 * Sorts tiers widest-window-first and drops anything malformed.
 *
 * The submit path already normalizes before persisting, so this is a guard for
 * hand-edited rows and older snapshots rather than the common case — but it
 * means `computeRefundCents` can scan in order without re-sorting on every
 * cancellation.
 */
export function normalizeTiers(raw: unknown): CancellationTier[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (t): t is CancellationTier =>
        !!t &&
        typeof t === 'object' &&
        Number.isFinite((t as CancellationTier).daysBefore) &&
        Number.isFinite((t as CancellationTier).refundPercent),
    )
    .map((t) => ({
      daysBefore: Math.max(0, Math.trunc(t.daysBefore)),
      refundPercent: Math.min(100, Math.max(0, Math.trunc(t.refundPercent))),
    }))
    .sort((a, b) => b.daysBefore - a.daysBefore);
}

/** A stored policy row, as much of it as the resolver needs. */
export interface PolicyRow {
  id: string;
  version: number;
  tiers: unknown;
  notes: string | null;
  nonRefundableDepositCents: number;
}

/**
 * Every rung of the chain below the booking's own snapshot, loaded together.
 *
 * Built by `CancellationPoliciesService.loadSources` — one place, so the rule
 * that a listing's frozen pointer may be `superseded` cannot be forgotten by
 * one of the three callers.
 */
export interface PolicySources {
  /**
   * `properties.cancellation_policy_id` target. Status may be `approved` OR
   * `superseded` — a listing frozen at host v2 keeps v2 after v3 is approved.
   * Never `pending` or `rejected`.
   */
  listingPolicy: PolicyRow | null;
  /** `properties.cancellation_preset` — typed, survives a wholesale `rules` replace. */
  listingPreset: string | null;
  /** `properties.rules` — legacy, the answer for every pre-feature listing. */
  rules: unknown | null;
  /** `users.default_cancellation_policy_id` target, `approved` only. */
  hostPolicy: PolicyRow | null;
  /** `users.default_cancellation_preset`. */
  hostPreset: string | null;
}

/** Builds the custom arm of an EffectivePolicy, or null if the row is unusable. */
function policyFromRow(row: PolicyRow | null): EffectivePolicy | null {
  if (!row) return null;
  const tiers = normalizeTiers(row.tiers);
  if (tiers.length === 0) return null;
  return {
    mode: 'custom',
    policyId: row.id,
    version: row.version,
    tiers,
    notes: row.notes,
    nonRefundableDepositCents: Math.max(0, row.nonRefundableDepositCents),
  };
}

/**
 * Decides which policy governs a booking.
 *
 * Precedence, strongest first:
 *   1. the booking's own snapshot — the terms as they stood when the traveler
 *      paid, so a host editing their policy mid-stay cannot change a refund
 *      retroactively;
 *   2. the listing's frozen policy pointer — a listing-specific override, or
 *      the host default as it stood when the listing was created;
 *   3. the listing's typed preset column — a preset-level override;
 *   4. `properties.rules.cancellationPolicy` — the legacy preset, for every
 *      listing created before the typed column existed;
 *   5. the host's approved custom default;
 *   6. the host's chosen preset — which is also what applies while a custom
 *      default is pending review or after one is rejected;
 *   7. `flexible`.
 *
 * Rungs 1-4 mean a booking taken under the old per-listing model, or on a
 * listing that never opted in, resolves exactly as it did before.
 */
export function resolveEffectivePolicy(
  snapshot: unknown | null,
  sources: PolicySources | null,
): EffectivePolicy {
  const fromSnapshot = policyFromSnapshot(snapshot);
  if (fromSnapshot) return fromSnapshot;

  const ruleBag = (sources?.rules as Record<string, unknown>) ?? {};
  // The deposit rides with whichever rung wins, so the legacy dollars value and
  // a policy row's cents value never mix.
  const legacyDeposit = depositCentsFromRules(ruleBag);

  const fromListing = policyFromRow(sources?.listingPolicy ?? null);
  if (fromListing) return fromListing;

  if (sources?.listingPreset) {
    return {
      mode: 'preset',
      preset: sources.listingPreset,
      nonRefundableDepositCents: legacyDeposit,
    };
  }

  const legacyPreset = ruleBag['cancellationPolicy'] as string | undefined;
  if (legacyPreset) {
    return {
      mode: 'preset',
      preset: legacyPreset,
      nonRefundableDepositCents: legacyDeposit,
    };
  }

  // A host-scope ladder is submitted with no listing context, so its deposit
  // seeds to 0. Fall back to the listing's own wizard deposit rather than
  // silently dropping it when a listing inherits the account policy.
  const fromHost = policyFromRow(sources?.hostPolicy ?? null);
  if (fromHost) {
    return fromHost.mode === 'custom' &&
      fromHost.nonRefundableDepositCents === 0
      ? { ...fromHost, nonRefundableDepositCents: legacyDeposit }
      : fromHost;
  }

  return {
    mode: 'preset',
    preset: sources?.hostPreset ?? 'flexible',
    nonRefundableDepositCents: legacyDeposit,
  };
}

/**
 * The refund a policy implies.
 *
 * Preset arm: all-or-nothing windows, reproduced verbatim from the original
 * calculator — including the `default: full refund` for an unrecognised
 * string. That default is load-bearing for existing data: the listing wizard
 * once offered a `custom` option that no backend code read, and those listings
 * refund in full today. Changing it would silently alter live behaviour.
 *
 * Custom arm: scan the (already descending) tiers and take the first rung the
 * traveler still qualifies for. Cancelling inside the tightest window matches
 * no rung and refunds nothing. `requiresAdjudication` is always true here — the
 * number returned is what the admin sees pre-filled, never what gets charged.
 */
export function computeRefundCents(
  policy: EffectivePolicy,
  totalCents: number,
  days: number,
): RefundOutcome {
  const { percent, matchedTier } = windowPercent(policy, days);
  const baseRefundCents = Math.min(
    totalCents,
    Math.max(0, Math.round((totalCents * percent) / 100)),
  );

  return {
    refundCents: Math.max(
      0,
      baseRefundCents - policy.nonRefundableDepositCents,
    ),
    requiresAdjudication: policy.mode === 'custom',
    matchedTier,
  };
}

/**
 * How much of the total the policy window makes refundable, as a percentage,
 * before any deposit or platform fee is withheld.
 *
 * Split out of `computeRefundCents` so the settlement engine can subtract the
 * platform's service fee from the same base rather than from an amount the
 * deposit has already been taken out of. Both callers therefore agree on the
 * window by construction; they cannot drift.
 */
export function windowPercent(
  policy: EffectivePolicy,
  days: number,
): { percent: number; matchedTier: CancellationTier | null } {
  if (policy.mode === 'preset') {
    /*
     * Boundaries are INCLUSIVE: "full refund up to 14 days before arrival"
     * pays out at exactly 14 days, which is what the listing wizard, the
     * traveler app and the admin console all tell people. The original
     * calculator used `>`, so cancelling on the boundary day paid nothing
     * despite the copy — and custom tier ladders, which match on
     * `daysBefore <= days`, disagreed with the presets at that one day.
     * Both now mean the same thing.
     */
    let eligibleForRefund: boolean;
    switch (policy.preset) {
      case 'flexible':
        eligibleForRefund = days >= 1;
        break;
      case 'moderate':
        eligibleForRefund = days >= 5;
        break;
      case 'strict':
        eligibleForRefund = days >= 14;
        break;
      default:
        eligibleForRefund = true; // unknown policy → safe default: full refund
    }
    return { percent: eligibleForRefund ? 100 : 0, matchedTier: null };
  }

  const matchedTier =
    policy.tiers.find((tier) => tier.daysBefore <= days) ?? null;
  return { percent: matchedTier?.refundPercent ?? 0, matchedTier };
}

/** How many days ahead each preset needs for a refund (see computeRefundCents). */
const PRESET_DAYS: Record<string, number> = {
  flexible: 1,
  moderate: 5,
  strict: 14,
};

/** The policy in plain words, for the traveler's cancel page. */
export function describePolicy(policy: EffectivePolicy): {
  label: string;
  lines: string[];
} {
  const dollars = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;
  const deposit =
    policy.nonRefundableDepositCents > 0
      ? [
          `The ${dollars(policy.nonRefundableDepositCents)} deposit is not refundable.`,
        ]
      : [];
  if (policy.mode === 'custom') {
    const tiers = [...policy.tiers]
      .sort((a, b) => b.daysBefore - a.daysBefore)
      .map((t) =>
        t.daysBefore > 0
          ? `Cancel ${t.daysBefore}+ day${t.daysBefore === 1 ? '' : 's'} before check-in: ${t.refundPercent}% back.`
          : `Cancel on the day: ${t.refundPercent}% back.`,
      );
    return {
      label: "Host's own policy",
      lines: [
        ...tiers,
        ...(policy.notes?.trim() ? [policy.notes.trim()] : []),
        ...deposit,
      ],
    };
  }
  const days = PRESET_DAYS[policy.preset];
  const name = policy.preset.charAt(0).toUpperCase() + policy.preset.slice(1);
  if (days === undefined)
    return { label: name, lines: ['Full refund if you cancel.', ...deposit] };
  return {
    label: name,
    lines: [
      `Full refund if you cancel at least ${days} day${days === 1 ? '' : 's'} before check-in.`,
      `Cancel later than that and the stay is not refunded.`,
      ...deposit,
    ],
  };
}
