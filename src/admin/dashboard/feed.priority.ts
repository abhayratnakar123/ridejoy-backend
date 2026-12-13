import { FIRST_RESPONSE_TARGET_HOURS } from './attention.types';
import type { FeedItem, FeedKind, FeedPriority } from './feed.types';

/** Anything waiting longer than this, with no stronger reason, is medium. */
const STALE_HOURS = 24;

const RANK: Record<FeedPriority, number> = { high: 0, medium: 1, low: 2 };

/**
 * A fixed rule, not a judgement. High means money that failed to move, a
 * complaint that repeats, or a ticket past the promised reply time; age alone
 * only ever lifts an item to medium.
 */
export function feedPriority(input: {
  kind: FeedKind;
  ageHours: number;
  failed?: boolean;
  repeat?: boolean;
  /** Support only: whether the ticket has never had a first reply. A ticket
   *  that was answered, however old, is not past a "first response" target it
   *  already met — it falls back to the normal age rule below. */
  awaitingFirstResponse?: boolean;
}): FeedPriority {
  if (input.failed || input.repeat) return 'high';
  if (
    input.kind === 'support' &&
    input.awaitingFirstResponse &&
    input.ageHours >= FIRST_RESPONSE_TARGET_HOURS
  )
    return 'high';
  return input.ageHours >= STALE_HOURS ? 'medium' : 'low';
}

/** Priority first, then oldest first. */
export function compareFeed(a: FeedItem, b: FeedItem): number {
  return RANK[a.priority] - RANK[b.priority] || b.ageHours - a.ageHours;
}
