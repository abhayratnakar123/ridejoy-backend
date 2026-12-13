import { describe, expect, it } from '@jest/globals';
import {
  bookingAttentionSql,
  HOST_RESPONSE_TARGET_HOURS,
} from './booking-attention';

describe('bookingAttentionSql', () => {
  it('qualifies every column with the alias it is given', () => {
    // An unqualified `status` is ambiguous the moment the list query joins
    // listings or properties, both of which have a status column.
    const sql = bookingAttentionSql('any', 'b');
    expect(sql).not.toMatch(/(?<!\.)\b(status|payment_status|created_at)\b/);
  });

  it('ignores failed payments on bookings the expiry cron already cancelled', () => {
    expect(bookingAttentionSql('payment_failed', 'b')).toBe(
      "(b.payment_status = 'failed' AND b.status <> 'cancelled')",
    );
  });

  it('measures host overdue in UTC against the response target', () => {
    const sql = bookingAttentionSql('host_overdue', 'b');
    expect(sql).toContain("b.status = 'awaiting_host'");
    expect(sql).toContain("(now() AT TIME ZONE 'utc')");
    expect(sql).toContain(`interval '${HOST_RESPONSE_TARGET_HOURS} hours'`);
  });

  it('makes any exactly the OR of the two kinds', () => {
    expect(bookingAttentionSql('any', 'x')).toBe(
      `(${bookingAttentionSql('host_overdue', 'x')} OR ${bookingAttentionSql('payment_failed', 'x')})`,
    );
  });
});
