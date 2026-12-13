/** The name fields any user-ish row exposes. Structural so entities, query
 *  projections and plain DTOs all satisfy it without importing User. */
export interface NameSource {
  preferredName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

/**
 * Resolves the name to show for a user: preferred name if they set one,
 * otherwise "first last". Returns null when neither yields anything usable, so
 * each caller can pick its own fallback ('RideJoy' for a notification sender,
 * null for an API field, ...).
 *
 * Why this exists: `preferredName ?? firstLast` looks right and is wrong.
 * Nullish coalescing only falls through on null/undefined, but `preferred_name`
 * is an empty string for most rows — the profile form writes '' rather than
 * NULL when the field is left blank. 64 of 115 production users are in exactly
 * that state, so `??` returned '' and their names rendered blank in chat and in
 * booking responses. The fix is `||`, which also treats '' as absent, plus a
 * trim so a whitespace-only value doesn't sneak through.
 */
export function resolveDisplayName(
  user: NameSource | null | undefined,
): string | null {
  if (!user) return null;

  const preferred = trimmed(user.preferredName);
  if (preferred) return preferred;

  const full = [trimmed(user.firstName), trimmed(user.lastName)]
    .filter((part): part is string => part !== null)
    .join(' ');

  return full || null;
}

function trimmed(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const result = value.trim();
  return result.length > 0 ? result : null;
}
