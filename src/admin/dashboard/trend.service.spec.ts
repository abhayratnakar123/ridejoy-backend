import { describe, expect, it } from '@jest/globals';
import { toTrendRow } from './trend.service';

describe('toTrendRow', () => {
  it('converts the bigint value_cents column into a camelCase valueCents number', () => {
    expect(
      toTrendRow({ day: '2026-09-09', bookings: 3, value_cents: '63000' }),
    ).toEqual({ day: '2026-09-09', bookings: 3, valueCents: 63000 });
  });

  it('passes an empty day through as real zeroes, not an absence', () => {
    expect(
      toTrendRow({ day: '2026-08-20', bookings: 0, value_cents: '0' }),
    ).toEqual({ day: '2026-08-20', bookings: 0, valueCents: 0 });
  });

  it('leaves the bookings count untouched — it already arrives as a number', () => {
    expect(
      toTrendRow({ day: '2026-08-19', bookings: 5, value_cents: '204750' })
        .bookings,
    ).toBe(5);
  });
});
