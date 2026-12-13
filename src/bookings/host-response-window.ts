const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * How long a host has to approve a request booking, keyed on how far ahead of
 * check-in it was made. First tier whose `minLeadDays` the booking meets wins.
 *
 * Every tier's window is at least one day shorter than its minimum lead, so an
 * unanswered request always expires before the check-in date — never on it.
 * Bookings made under 8 days out keep the original flat 24 hours.
 */
const RESPONSE_TIERS: { minLeadDays: number; windowMs: number }[] = [
  { minLeadDays: 26, windowMs: 25 * MS_PER_DAY },
  { minLeadDays: 15, windowMs: 14 * MS_PER_DAY },
  { minLeadDays: 8, windowMs: 7 * MS_PER_DAY },
];
export const DEFAULT_HOST_RESPONSE_WINDOW_MS = 24 * MS_PER_HOUR;

/**
 * When an unanswered request booking made at `bookedAt` for `checkInDate`
 * (YYYY-MM-DD) is auto-cancelled and refunded.
 *
 * Lead time is counted in whole calendar days from the UTC date of `bookedAt`
 * to the check-in date, so booked Sep 18 for Sep 26 is 8 days → 7-day window.
 */
export function hostResponseDeadline(bookedAt: Date, checkInDate: string): Date {
  const bookedDay = Date.UTC(
    bookedAt.getUTCFullYear(),
    bookedAt.getUTCMonth(),
    bookedAt.getUTCDate(),
  );
  const checkInDay = new Date(checkInDate.slice(0, 10)).getTime();
  const leadDays = Math.round((checkInDay - bookedDay) / MS_PER_DAY);

  const tier = RESPONSE_TIERS.find((t) => leadDays >= t.minLeadDays);
  return new Date(
    bookedAt.getTime() + (tier?.windowMs ?? DEFAULT_HOST_RESPONSE_WINDOW_MS),
  );
}
