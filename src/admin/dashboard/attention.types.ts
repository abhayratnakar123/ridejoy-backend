/** RideJoy's first-response target for support tickets. Confirmed with the
 *  product owner 2026-09-16. It was not encoded anywhere before, which is why
 *  tickets sat 107 and 92 days unanswered without the console saying so. */
export const FIRST_RESPONSE_TARGET_HOURS = 24;

/** Only `critical` and `warning` may render in coral. */
export type AttentionSeverity = 'critical' | 'warning' | 'normal';

export interface AttentionItem {
  label: string;
  count: number;
  href: string;
}

/**
 * One queue that needs a human.
 *
 * The breakdown is the point: "12 identity reviews" is a counter, while "7 new
 * / 3 awaiting user / 2 manual, oldest 29h" is a queue someone can work.
 */
export interface AttentionGroup {
  key: string;
  label: string;
  total: number;
  items: AttentionItem[];
  /** Null when the queue is empty, or when age is not a meaningful signal for
   *  that source (e.g. a failed payment or payout, which is critical on
   *  arrival rather than after sitting for a while). */
  oldest: { hours: number; href: string } | null;
  severity: AttentionSeverity;
  href: string;
}

export interface AttentionResponse {
  /** Groups with `total` 0 are omitted, so an all-clear is an empty array and
   *  the UI can say so once rather than render a row of zeroes. */
  groups: AttentionGroup[];
}
