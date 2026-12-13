import { describe, expect, it } from '@jest/globals';
import { delta, toWindow } from './now.service';

describe('delta', () => {
  it('returns null when the prior period was zero — no basis for comparison', () => {
    expect(delta(5, 0)).toBeNull();
  });

  it('returns null when both periods are zero, not 0', () => {
    // A real "no change" (equal nonzero values) is 0; an undefined baseline
    // must stay null so the two are never confused on the dashboard.
    expect(delta(0, 0)).toBeNull();
  });

  it('returns 0 for a real no-change, distinct from the null "no baseline" case', () => {
    expect(delta(10, 10)).toBe(0);
  });

  it('computes a positive percentage for a real increase', () => {
    expect(delta(15, 10)).toBe(50);
  });

  it('computes a negative percentage for a real decrease', () => {
    expect(delta(5, 10)).toBe(-50);
  });
});

describe('toWindow', () => {
  it('reads one window out of the flat SQL row by prefix', () => {
    const row = {
      today_arrivals: '3',
      today_departures: '2',
      today_reservations: '9',
      tomorrow_arrivals: '1',
      tomorrow_departures: '0',
      tomorrow_reservations: '7',
      next7_arrivals: '12',
      next7_departures: '10',
      next7_reservations: '30',
    };
    expect(toWindow(row, 'tomorrow')).toEqual({
      arrivals: 1,
      departures: 0,
      reservations: 7,
    });
    expect(toWindow(row, 'next7')).toEqual({
      arrivals: 12,
      departures: 10,
      reservations: 30,
    });
  });

  it('is zeros, not undefined, when the query returned no row', () => {
    expect(toWindow(undefined, 'today')).toEqual({
      arrivals: 0,
      departures: 0,
      reservations: 0,
    });
  });
});
