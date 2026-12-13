const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type StayRange =
  | {
      ok: true;
      checkInDate: string;
      checkOutDate: string;
      nights: number;
      /**
       * The traveler asked for a single date. `checkOutDate` above is the
       * internal `+1 day` storage form — never show it to them.
       */
      isDayUse: boolean;
    }
  | { ok: false; reason: string };

/** `YYYY-MM-DD` in UTC — the shape the date-only booking/calendar columns use. */
function toDateOnly(date: Date): string {
  return date.toISOString().split('T')[0];
}

/**
 * The earliest calendar date that is still "today" somewhere on Earth — the
 * date at UTC−12. Stays are plain dates chosen in the traveler's local
 * calendar, so "today" must not mean UTC today: at 8pm in California it is
 * already tomorrow in UTC, and a UTC cut-off would reject the traveler's own
 * today (and, with a midnight-UTC comparison, their tomorrow too).
 */
export function earliestBookableDate(now: Date = new Date()): string {
  return toDateOnly(new Date(now.getTime() - 12 * 60 * 60 * 1000));
}

/**
 * The latest calendar date that is already "today" somewhere on Earth — the
 * date at UTC+14. The mirror of `earliestBookableDate`: a stay whose check-in
 * is on or before this date may already have started for its traveler, so
 * anything that must leave a stay in progress alone cuts off here rather than
 * at UTC today.
 */
export function latestCurrentDate(now: Date = new Date()): string {
  return toDateOnly(new Date(now.getTime() + 14 * 60 * 60 * 1000));
}

/**
 * True when `checkIn` (YYYY-MM-DD, or an ISO string whose date part is used)
 * is already over in every timezone. Compares dates, never instants: parsing
 * the check-in as midnight UTC and comparing it with `new Date()` rejected
 * same-day stays everywhere, and next-day stays for anyone west of UTC once
 * UTC passed midnight.
 */
export function isCheckInInPast(checkIn: string, now: Date = new Date()): boolean {
  return checkIn.slice(0, 10) < earliestBookableDate(now);
}

/**
 * Normalize a requested stay to the half-open range `[checkIn, checkOut)` that
 * every availability query in this codebase assumes (`cal.date >= checkIn AND
 * cal.date < checkOut`, `b.checkInDate < checkOut AND b.checkOutDate > checkIn`).
 *
 * Three outcomes:
 *  - **Single day** — `checkIn === checkOut`: a day-use stay. The traveler
 *    occupies that one date, so it normalizes to `checkOut = checkIn + 1 day`
 *    and counts as one night. Storing it that way is what makes it visible to
 *    the queries above — a booking held as `checkOut === checkIn` describes an
 *    empty range, so the host's calendar blocks wouldn't apply to it and the
 *    next traveler's overlap check wouldn't see it, which is a double-booking.
 *    That `+1` is an internal storage detail; `isDayUse` is the flag callers
 *    render from, never the range itself.
 *  - **Multi-day experience** — `checkIn !== checkOut` and `opts.allowMultiDay`
 *    is true: also a day-use booking (`isDayUse: true`), but spanning the real
 *    range the traveler asked for — `checkOutDate`/`nights` are computed
 *    exactly as an ordinary stay would be, just tagged as day-use so pricing
 *    and receipts frame it as N days of the same experience, not N nights of
 *    lodging. Rejected with a reason when it exceeds `opts.maxDays`.
 *  - **Ordinary stay** — `checkIn !== checkOut` and multi-day isn't allowed:
 *    `isDayUse: false`, same as before.
 *
 * `allowDayUse` gates whether a single date is a stay at all, and
 * `allowMultiDay`/`maxDays` gate the multi-day case — only day-experience
 * listings that opted in get either. Both default to permissive/off because
 * several callers (search, the pre-transaction validation in
 * `initiateBooking`) run before the property is loaded; the listing-aware gate
 * belongs at the one place holding the property, which is `reserveBookingInTx`
 * (and `checkAvailability`, which already has it).
 *
 * Reversed ranges (check-out strictly before check-in) are rejected; there's no
 * sane stay to infer, and negative nights flow straight into pricing.
 *
 * Callers report the failure in their own idiom, so this returns a result rather
 * than throwing.
 */
export function normalizeStayRange(
  checkIn: string,
  checkOut: string,
  opts: { allowDayUse?: boolean; allowMultiDay?: boolean; maxDays?: number } = {},
): StayRange {
  const start = new Date(checkIn);
  const end = new Date(checkOut);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { ok: false, reason: 'Check-in and check-out must be valid dates' };
  }

  // Compared as calendar dates, never as instants: these are plain dates the
  // traveler picked, and a client that sends `2026-09-23T10:00:00Z` for the
  // check-out of a one-day booking means the same day, not a 10-hour stay.
  // Decided before the reversed-range check below, so a stray time component
  // on the check-in can't make a same-day request look like it runs backwards.
  const startDate = checkIn.slice(0, 10);
  const isDayUse = startDate === checkOut.slice(0, 10);

  if (!isDayUse && end < start) {
    return {
      ok: false,
      reason: 'Check-out date cannot be before check-in date',
    };
  }

  if (isDayUse && opts.allowDayUse === false) {
    return {
      ok: false,
      reason:
        'Check-out date must be after check-in date — this listing is not a single-day experience',
    };
  }

  // Same day in, same day out — hold it as the single date it occupies.
  const checkOutDate = isDayUse
    ? toDateOnly(new Date(new Date(startDate).getTime() + MS_PER_DAY))
    : checkOut;

  const nights = Math.max(
    1,
    Math.round(
      (new Date(checkOutDate).getTime() - start.getTime()) / MS_PER_DAY,
    ),
  );

  // A genuine range on a listing that opted into multi-day experiences is
  // ALSO day-use — N days of the same experience, not N nights of lodging.
  const multiDay = !isDayUse && opts.allowMultiDay === true;
  if (multiDay && nights > (opts.maxDays ?? Infinity)) {
    return {
      ok: false,
      reason: `This experience can be booked for at most ${opts.maxDays} consecutive days — you asked for ${nights}`,
    };
  }

  return {
    ok: true,
    checkInDate: checkIn,
    checkOutDate,
    nights,
    isDayUse: isDayUse || multiDay,
  };
}

/**
 * Every calendar date in the half-open range `[checkInDate, checkOutDateExclusive)`,
 * as `YYYY-MM-DD` strings. Used to check per-day capacity (e.g. a day-experience
 * time slot) across a multi-day span, one date at a time.
 */
export function datesInRange(
  checkInDate: string,
  checkOutDateExclusive: string,
): string[] {
  const dates: string[] = [];
  const cursor = new Date(checkInDate.slice(0, 10));
  const end = new Date(checkOutDateExclusive.slice(0, 10));
  while (cursor < end) {
    dates.push(toDateOnly(cursor));
    cursor.setTime(cursor.getTime() + MS_PER_DAY);
  }
  return dates;
}
