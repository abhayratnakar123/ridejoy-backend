import { describe, expect, it } from '@jest/globals';
import {
  hoursMetric,
  percentMetric,
  trackedMetric,
  untrackedMetric,
} from './health.service';

describe('trackedMetric', () => {
  it('carries a real value with tracked: true', () => {
    expect(trackedMetric(10)).toEqual({ value: 10, tracked: true });
  });

  it('carries a real zero as a real zero, not an absence', () => {
    // A quiet day (a genuine 0) must still look tracked — only the untracked
    // path is allowed to report a null value.
    expect(trackedMetric(0)).toEqual({ value: 0, tracked: true });
  });
});

describe('untrackedMetric', () => {
  it('always reports a null value, never a 0', () => {
    const metric = untrackedMetric('no instrumentation exists');
    expect(metric.value).toBeNull();
    expect(metric.tracked).toBe(false);
  });

  it('carries the reason so the UI never invents its own excuse', () => {
    expect(untrackedMetric('too few data points').note).toBe(
      'too few data points',
    );
  });
});

describe('percentMetric', () => {
  it('rounds to a whole percent', () => {
    expect(percentMetric(2, 3, 'x')).toEqual({ value: 67, tracked: true });
  });
  it('is untracked, never 0% or NaN, when there is nothing to divide by', () => {
    expect(percentMetric(0, 0, 'No listings yet')).toEqual({
      value: null,
      tracked: false,
      note: 'No listings yet',
    });
  });
});

describe('hoursMetric', () => {
  it('parses the numeric string Postgres returns', () => {
    expect(hoursMetric('0.7', 'x')).toEqual({ value: 0.7, tracked: true });
  });
  it('keeps a real zero-hour median as tracked', () => {
    expect(hoursMetric('0.0', 'x')).toEqual({ value: 0, tracked: true });
  });
  it('is untracked when there is no median to take', () => {
    expect(hoursMetric(null, 'No host has answered a request yet')).toEqual({
      value: null,
      tracked: false,
      note: 'No host has answered a request yet',
    });
  });
});
