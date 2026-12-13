/**
 * Promo codes a traveler can enter at checkout.
 *
 * Today there is one kind: a code that waives the traveler's service fee on
 * one booking. The host's fee is untouched (it is worked out from the stay's
 * base price, never from what the traveler paid in fees), so the host is paid
 * exactly as usual.
 */
export const NO_TRAVELER_FEE_CODES: ReadonlySet<string> = new Set(['THANKYOU']);

/** Upper-cased, spaces removed — "thank you " and "THANKYOU" are the same code. */
export function normalizePromoCode(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, '').toUpperCase();
}

export function isNoTravelerFeeCode(code: string): boolean {
  return NO_TRAVELER_FEE_CODES.has(code);
}

export const PROMO_INVALID_MESSAGE =
  "That code doesn't look right. Check the spelling and try again.";
export const PROMO_USED_MESSAGE =
  "You've already used this code on a booking. It's good for one booking.";
