export interface PayoutRow {
  paid_count: string;
  paid_cents: string;
  failed_count: string;
  last_failure_reason: string | null;
}

export interface PayoutSummary {
  paidCount: number;
  paidCents: number;
  failedCount: number;
  /** The most recent failure's reason, so an operator can act without Stripe. */
  lastFailureReason: string | null;
}

export interface ResponseRow {
  responded: string;
  median_hours: string | null;
  waiting: string;
}

export interface HostResponse {
  /** Request-to-book bookings this host approved or declined. */
  respondedCount: number;
  /** Null when nothing has been answered: no answer is not a 0h answer. */
  medianHours: number | null;
  /** Bookings sitting in awaiting_host right now. */
  waitingCount: number;
}

export function toPayoutSummary(row: PayoutRow | undefined): PayoutSummary {
  return {
    paidCount: Number(row?.paid_count ?? 0),
    paidCents: Number(row?.paid_cents ?? 0),
    failedCount: Number(row?.failed_count ?? 0),
    lastFailureReason: row?.last_failure_reason ?? null,
  };
}

export function toHostResponse(row: ResponseRow | undefined): HostResponse {
  return {
    respondedCount: Number(row?.responded ?? 0),
    medianHours: row?.median_hours == null ? null : Number(row.median_hours),
    waitingCount: Number(row?.waiting ?? 0),
  };
}
