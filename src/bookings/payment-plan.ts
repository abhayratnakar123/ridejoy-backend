/**
 * Payment plans: a non-refundable deposit now, the rest in monthly payments
 * that finish a set number of days before the trip.
 *
 * Pure functions — no Nest, no repositories, no clock beyond the `today` the
 * caller passes. The preview endpoint, the booking flow and the tests all build
 * a schedule through `buildPaymentSchedule`, so the dates and amounts a
 * traveler agrees to at checkout are exactly the ones that get charged.
 *
 * Modelled on how long-lead riding holidays are sold (Active Riding Trips, for
 * one): a $500 deposit that is non-refundable, with the balance due 60 days
 * before travel.
 */

/** The host's per-listing setting, stored on `properties.payment_plan`. */
export interface PaymentPlanSettings {
  enabled: boolean;
  /** The host's non-refundable deposit, in cents. */
  depositCents: number;
  /** The balance is due this many days before check-in. */
  balanceDueDays: number;
  /** Only offered when the trip costs at least this much. 0 = any trip. */
  minTripCents: number;
}

/** The balance can't be due sooner than this before check-in. */
export const MIN_BALANCE_DUE_DAYS = 14;
export const MAX_BALANCE_DUE_DAYS = 365;
/**
 * The first monthly payment is never sooner than this after booking, and a
 * plan is only offered when the balance is due at least this far out — any
 * closer and the traveler should simply pay in full.
 */
export const MIN_LEAD_DAYS = 14;
/** Monthly payments are capped; a longer runway just makes each one bigger. */
export const MAX_INSTALLMENTS = 12;
/**
 * RideJoy only offers payment plans on trips of $1,000 or more, whatever the
 * host set. Smaller trips pay in full (Klarna and Affirm still split them).
 */
export const PLATFORM_MIN_PLAN_TRIP_CENTS = 100_000;

/**
 * Reads a stored setting, or null when the listing doesn't offer a plan.
 * Stored as jsonb and written by clients, so nothing is trusted blind.
 */
export function normalizePlanSettings(
  raw: unknown,
): PaymentPlanSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r['enabled'] !== true) return null;

  const depositCents = Math.round(Number(r['depositCents']));
  const balanceDueDays = Math.trunc(Number(r['balanceDueDays']));
  const minTripCents = Math.round(Number(r['minTripCents'] ?? 0));

  if (!Number.isFinite(depositCents) || depositCents <= 0) return null;
  if (
    !Number.isFinite(balanceDueDays) ||
    balanceDueDays < MIN_BALANCE_DUE_DAYS ||
    balanceDueDays > MAX_BALANCE_DUE_DAYS
  ) {
    return null;
  }

  return {
    enabled: true,
    depositCents,
    balanceDueDays,
    minTripCents:
      Number.isFinite(minTripCents) && minTripCents > 0 ? minTripCents : 0,
  };
}

export interface ScheduledPayment {
  /** 1-based; the deposit is payment 0. */
  seq: number;
  /** YYYY-MM-DD. */
  dueDate: string;
  amountCents: number;
}

export interface PaymentSchedule {
  /** Charged at checkout: the host's deposit plus RideJoy's service fee. */
  firstChargeCents: number;
  hostDepositCents: number;
  tripTotalCents: number;
  /** YYYY-MM-DD — the last payment's date. */
  balanceDueDate: string;
  installments: ScheduledPayment[];
}

export interface ScheduleInput {
  tripTotalCents: number;
  /** RideJoy's cut of the total; collected with the deposit. */
  serviceFeesCents: number;
  settings: PaymentPlanSettings | null;
  /** YYYY-MM-DD */
  checkInDate: string;
  /** YYYY-MM-DD, in the same calendar the check-in date is written in. */
  today: string;
}

/**
 * The schedule a traveler would agree to, or null when no plan can be offered
 * (the listing has none, the trip is under $1,000 or the host's minimum, the deposit
 * already covers it, or the balance would be due too soon).
 *
 * The service fee rides on the first charge rather than being spread out. It
 * is non-refundable whenever the traveler backs out, so collecting it up front
 * means a traveler who stops paying has already covered it, and the host's
 * deposit is never eaten into by it.
 */
export function buildPaymentSchedule(
  input: ScheduleInput,
): PaymentSchedule | null {
  const { settings } = input;
  if (!settings || !settings.enabled) return null;

  const total = Math.round(input.tripTotalCents);
  if (!Number.isFinite(total) || total <= 0) return null;
  if (total < PLATFORM_MIN_PLAN_TRIP_CENTS) return null;
  if (settings.minTripCents > 0 && total < settings.minTripCents) return null;

  const fee = Math.min(
    Math.max(0, Math.round(input.serviceFeesCents || 0)),
    total,
  );
  const firstCharge = settings.depositCents + fee;
  if (firstCharge >= total) return null;

  const balanceDueDate = addDays(input.checkInDate, -settings.balanceDueDays);
  const earliest = addDays(input.today, MIN_LEAD_DAYS);
  if (balanceDueDate < earliest) return null;

  // Walk back from the due date one month at a time, so the last payment
  // always lands on the due date and the first one is at least two weeks out.
  const dates: string[] = [];
  for (let back = 0; back < MAX_INSTALLMENTS; back++) {
    const d = addMonths(balanceDueDate, -back);
    if (d < earliest) break;
    dates.unshift(d);
  }

  const remaining = total - firstCharge;
  const each = Math.floor(remaining / dates.length);
  const leftover = remaining - each * dates.length;

  return {
    firstChargeCents: firstCharge,
    hostDepositCents: settings.depositCents,
    tripTotalCents: total,
    balanceDueDate,
    installments: dates.map((dueDate, i) => ({
      seq: i + 1,
      dueDate,
      // Odd cents go on the first payment, so the rest read as even amounts.
      amountCents: each + (i === 0 ? leftover : 0),
    })),
  };
}

// ─── date helpers (UTC, YYYY-MM-DD) ─────────────────────────────────────────

export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parse(date: string): Date {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(date: string, days: number): string {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

/** Calendar months, clamped to the end of a shorter month (Mar 31 − 1 → Feb 28). */
export function addMonths(date: string, months: number): string {
  const d = parse(date);
  const day = d.getUTCDate();
  const target = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return toIsoDate(target);
}
