/**
 * How far past a host's own maximum we are willing to *ask*.
 *
 * A party of 6 on a listing that takes 4 is a booking the host can plausibly
 * make room for, so it becomes a request rather than a refusal. A party of 20
 * is not — sending it to the host would only fill their queue with something
 * they have to decline, and the traveler is better served by an immediate,
 * honest "this listing cannot take you".
 *
 * Deliberately a single exported constant. The booking path and the
 * pre-checkout probe both have to answer "would this become a request?" and
 * they must not be able to disagree — this codebase has already paid for that
 * lesson once, see the note above `HOLDS_INVENTORY_SQL` in
 * `availability.service.ts`, written after four call sites disagreed about what
 * consumes inventory.
 */
export const OVER_CAPACITY_MAX_RATIO = 2;

/** One static ceiling a request exceeded, reduced to the numbers involved. */
export interface Overage {
  /** The number the host configured. */
  limit: number;
  /** What this booking asked for. */
  requested: number;
}

/**
 * The largest party we will ask the host about, for a given maximum.
 *
 * Exposed so the pre-checkout probe can tell the app the ceiling up front
 * rather than letting a traveler discover it by being refused at checkout.
 */
export function maxWithApproval(limit: number): number {
  return limit * OVER_CAPACITY_MAX_RATIO;
}

/**
 * True when an overage is small enough to be worth asking the host about.
 *
 * A non-positive limit means the host never set one, so there is no maximum to
 * be over and nothing to convert — the caller should not have produced an
 * overage at all, but the guard keeps a misconfigured listing from turning
 * every booking into a request.
 */
export function isConvertibleOverage(overage: Overage): boolean {
  if (overage.limit <= 0) return false;
  return overage.requested <= maxWithApproval(overage.limit);
}
