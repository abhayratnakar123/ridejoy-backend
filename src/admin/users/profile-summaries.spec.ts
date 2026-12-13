import { describe, expect, it } from '@jest/globals';
import { toHostResponse, toPayoutSummary } from './profile-summaries';

describe('toPayoutSummary', () => {
  it('reads the aggregate row as numbers', () => {
    expect(
      toPayoutSummary({
        paid_count: '2',
        paid_cents: '10100',
        failed_count: '4',
        last_failure_reason: 'account_closed',
      }),
    ).toEqual({
      paidCount: 2,
      paidCents: 10100,
      failedCount: 4,
      lastFailureReason: 'account_closed',
    });
  });

  it('is all zeros for a host who has never been paid', () => {
    expect(toPayoutSummary(undefined)).toEqual({
      paidCount: 0,
      paidCents: 0,
      failedCount: 0,
      lastFailureReason: null,
    });
  });
});

describe('toHostResponse', () => {
  it('keeps an unknown median unknown rather than calling it instant', () => {
    // A host who has answered nothing has no response time. 0h would say
    // they answer instantly.
    expect(
      toHostResponse({ responded: '0', median_hours: null, waiting: '3' }),
    ).toEqual({
      respondedCount: 0,
      medianHours: null,
      waitingCount: 3,
    });
  });

  it('keeps a real zero-hour median', () => {
    expect(
      toHostResponse({ responded: '4', median_hours: '0.0', waiting: '0' })
        .medianHours,
    ).toBe(0);
  });
});
