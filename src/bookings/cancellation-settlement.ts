import {
  CancellationTier,
  EffectivePolicy,
  windowPercent,
} from './cancellation-policy';

/**
 * How a cancelled booking's money divides between the three parties.
 *
 * Pure functions — no Nest, no repositories, no clock beyond what the caller
 * passes. The companion to `cancellation-policy.ts`, which answers "how much of
 * this is refundable"; this file answers "so who ends up with what".
 *
 * Two rules, and they move independently:
 *
 *   • RideJoy's service fee is non-refundable whenever the TRAVELER backs out —
 *     it paid for the booking that was made, whether or not the host got as far
 *     as approving it. It is returned in full when the cancellation is not the
 *     traveler's doing: a host declining, a host missing their response
 *     deadline, or a host cancelling outright.
 *
 *   • The host's non-refundable deposit is earned only once the host COMMITTED.
 *     Before approval the host has given up nothing — no dates held, no other
 *     traveler turned away — so they retain nothing.
 */

/** Cents withheld from a cancellation and who they belong to. */
export interface Settlement {
  /** Cents to return to the traveler. */
  refundCents: number;
  /** Cents the host keeps, BEFORE the host service fee is applied. */
  hostRetainedCents: number;
  /** Cents RideJoy keeps. */
  platformRetainedCents: number;
  /** True when an admin must decide before any money moves. */
  requiresAdjudication: boolean;
  /** The custom-policy rung that produced the window, for the admin console. */
  matchedTier: CancellationTier | null;
}

export interface SettlementInput {
  totalCents: number;
  /** The platform's cut of `totalCents`. Never more than the total. */
  serviceFeesCents: number;
  policy: EffectivePolicy;
  /** Whole days from cancellation to check-in — `daysUntilCheckIn`. */
  days: number;
  /**
   * The host had approved (or instant-confirmed) this booking. False for a
   * request the host never answered.
   */
  hostCommitted: boolean;
}

/**
 * What a traveler-initiated cancellation settles to.
 *
 * Only ever called for a traveler cancel of a CAPTURED payment. Every other
 * cancellation is a full refund and never reaches here.
 */
export function settleCancellation(input: SettlementInput): Settlement {
  const { totalCents, policy, days, hostCommitted } = input;
  const fee = clampFee(input.serviceFeesCents, totalCents);

  if (!hostCommitted) {
    // The host never committed, so no deposit is owed and the policy window
    // does not apply — a strict listing must not leave the traveler with
    // nothing over a booking the host never even answered. RideJoy still keeps
    // its fee: the traveler is the one backing out.
    return {
      refundCents: Math.max(0, totalCents - fee),
      hostRetainedCents: 0,
      platformRetainedCents: Math.min(fee, totalCents),
      requiresAdjudication: false,
      matchedTier: null,
    };
  }

  const { percent, matchedTier } = windowPercent(policy, days);
  const refundable = Math.min(
    totalCents,
    Math.max(0, Math.round((totalCents * percent) / 100)),
  );
  const refundCents = Math.max(
    0,
    refundable - policy.nonRefundableDepositCents - fee,
  );

  return {
    ...deriveRetention({
      totalCents,
      serviceFeesCents: fee,
      refundedCents: refundCents,
      hostEligible: true,
    }),
    refundCents,
    // A custom tier ladder is a suggestion; an admin decides the real amount.
    requiresAdjudication: policy.mode === 'custom',
    matchedTier,
  };
}

export interface RetentionInput {
  totalCents: number;
  serviceFeesCents: number;
  /** What was ACTUALLY refunded — not what policy suggested. */
  refundedCents: number;
  /**
   * The host is owed a share at all. False whenever the cancellation was not a
   * traveler backing out of a committed booking, and for every state where the
   * money is not finally allocated — see `BookingsService.applySettlement`.
   */
  hostEligible: boolean;
}

/**
 * Splits whatever was NOT refunded between the platform and the host.
 *
 * A pure function of the three amounts, so it can be re-run after every change
 * to `refundAmountCents` — including an admin's partial refund, or a second
 * one on top — and always lands on the same answer for the same inputs.
 *
 * The platform is paid first, capped at its own fee: it never takes a share of
 * the stay itself. Everything above that belongs to the host, which is what
 * hands them the full stay value when a traveler cancels so late that the
 * policy window refunds nothing.
 */
export function deriveRetention(input: RetentionInput): {
  hostRetainedCents: number;
  platformRetainedCents: number;
} {
  const totalCents = Math.max(0, input.totalCents);
  const fee = clampFee(input.serviceFeesCents, totalCents);
  const refunded = Math.min(Math.max(0, input.refundedCents), totalCents);
  const retained = totalCents - refunded;

  const platformRetainedCents = Math.min(retained, fee);
  const hostRetainedCents = input.hostEligible
    ? retained - platformRetainedCents
    : 0;

  return { hostRetainedCents, platformRetainedCents };
}

/**
 * The service fee is client-supplied on every booking taken before fee
 * enforcement shipped, so it is never trusted blind: a negative or absent
 * value becomes 0, and one larger than the booking itself is capped. A 0 here
 * means the platform simply keeps nothing, which is the safe direction — it
 * cannot invent money that was never collected.
 */
function clampFee(serviceFeesCents: number, totalCents: number): number {
  if (!Number.isFinite(serviceFeesCents) || serviceFeesCents <= 0) return 0;
  return Math.min(Math.round(serviceFeesCents), Math.max(0, totalCents));
}
