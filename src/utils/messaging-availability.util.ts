/**
 * "Is this host around to chat today?" — the shared rule behind the host
 * setting, the public host profile, and the chat inbox, so all three can never
 * disagree.
 *
 * The model is deliberately a *dated* flag rather than a plain boolean: a host
 * who switches themselves off before a trail ride should be back on tomorrow
 * without having to remember to flip it. Availability therefore resolves to
 * `true` unless the host explicitly marked a day that has not passed yet.
 *
 * Nothing in the codebase stores a user timezone, so "today" is UTC unless the
 * client sends its own local date with the toggle — which is why the stored
 * date is compared with `>=` rather than `===`. A host in California who marks
 * themselves unavailable at 6pm local (already tomorrow in UTC) stays
 * unavailable rather than flickering back on; the cost is that the flag can
 * linger a few hours past their local midnight. Erring toward "not available"
 * is the right way round: it never promises a reply that isn't coming.
 */

export interface MessagingAvailabilityState {
  messagingAvailable: boolean;
  messagingAvailabilityDate: string | Date | null;
}

/** Today in UTC as `YYYY-MM-DD`. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Normalises whatever Postgres/TypeORM hands back for a `date` column. */
export function toDateString(value: string | Date | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value.slice(0, 10);
}

/**
 * True when the user can be shown as available to message right now.
 * Anyone who has never touched the setting is available.
 */
export function isAvailableToMessage(
  user: MessagingAvailabilityState | null | undefined,
): boolean {
  if (!user) return true;
  if (user.messagingAvailable !== false) return true;

  const marked = toDateString(user.messagingAvailabilityDate);
  if (!marked) return true;

  // The mark only holds for the day it was set for (and any later date a
  // client sent). Once that day is behind us, availability resets itself.
  return marked < todayUtc();
}
