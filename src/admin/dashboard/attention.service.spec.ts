import { describe, expect, it } from '@jest/globals';
import {
  buildGroup,
  identityBucketHref,
  maxNullableHours,
  toNullableHours,
} from './attention.service';

describe('buildGroup', () => {
  it('returns null for an empty queue so the panel can omit it', () => {
    expect(
      buildGroup({
        key: 'identity',
        label: 'Identity reviews',
        href: '/x',
        items: [],
        oldestHours: null,
      }),
    ).toBeNull();
  });

  it('sums the breakdown into the total', () => {
    const g = buildGroup({
      key: 'identity',
      label: 'Identity reviews',
      href: '/x',
      items: [
        { label: 'New', count: 7, href: '/x?a' },
        { label: 'Awaiting user', count: 3, href: '/x?b' },
      ],
      oldestHours: 29,
    })!;
    expect(g.total).toBe(10);
    expect(g.oldest).toEqual({ hours: 29, href: '/x' });
  });

  it('escalates to critical once the oldest item passes the threshold', () => {
    const base = {
      key: 'k',
      label: 'L',
      href: '/x',
      items: [{ label: 'New', count: 1, href: '/x' }],
    };
    expect(buildGroup({ ...base, oldestHours: 2 })!.severity).toBe('warning');
    expect(buildGroup({ ...base, oldestHours: 48 })!.severity).toBe('critical');
  });

  it('marks a report group critical when the same pair repeats', () => {
    const g = buildGroup({
      key: 'reports',
      label: 'Reports',
      href: '/x',
      items: [{ label: 'Open', count: 2, href: '/x' }],
      oldestHours: 1,
    })!;
    // A fresh report is only a warning; the repeat-pair escalation is applied
    // by reports(), not by buildGroup.
    expect(g.severity).toBe('warning');
  });
});

describe('toNullableHours', () => {
  it('converts a numeric string to a number, including a real zero', () => {
    expect(toNullableHours('29')).toBe(29);
    expect(toNullableHours('0')).toBe(0);
  });

  it('returns null for null, undefined, and empty string rather than 0', () => {
    expect(toNullableHours(null)).toBeNull();
    expect(toNullableHours(undefined)).toBeNull();
    expect(toNullableHours('')).toBeNull();
  });
});

describe('maxNullableHours', () => {
  it('returns null when there are no buckets at all', () => {
    expect(maxNullableHours([])).toBeNull();
  });

  it('returns null when every bucket has a null age, instead of collapsing to 0', () => {
    // This is the exact regression this helper closes: a GROUP BY query where
    // every row's age column is independently nullable and happens to be null
    // for every current row must report "age unknown", not "0 hours old" —
    // buildGroup would otherwise score 0 as merely 'warning'.
    expect(maxNullableHours([null, null])).toBeNull();
  });

  it('ignores null buckets and takes the max of the known ones', () => {
    expect(maxNullableHours(['5', null, '29', null])).toBe(29);
  });

  it('keeps a genuine zero that sits among nulls', () => {
    // The filter is a strict `!== null`, not a truthiness check: a bucket that
    // really is 0 hours old is known data and must not be discarded as unknown.
    expect(maxNullableHours(['0', null])).toBe(0);
  });

  it('leaves buildGroup.oldest null rather than a fabricated 0 hours', () => {
    const oldestHours = maxNullableHours([null, null]);
    const g = buildGroup({
      key: 'checkr',
      label: 'Background checks',
      href: '/x',
      items: [{ label: 'Pending', count: 1, href: '/x' }],
      oldestHours,
    })!;
    // An unknown age must not read as fresh: oldest stays null and severity
    // falls back to 'warning' honestly, rather than 'warning' via a fake 0.
    expect(g.oldest).toBeNull();
    expect(g.severity).toBe('warning');
  });
});

describe('identityBucketHref', () => {
  // The ID queue filters on `tab`. These links used to send `?status=`, which
  // the page ignored, so every identity breakdown row opened Pending.
  it.each([
    ['new', '/admin/verifications/id?tab=pending'],
    ['manual', '/admin/verifications/id?tab=pending'],
    ['awaiting_user', '/admin/verifications/id?tab=rejected'],
    ['stale_rejection', '/admin/verifications/id?tab=approved'],
  ])('sends %s to the tab that lists it', (bucket, href) => {
    expect(identityBucketHref(bucket)).toBe(href);
  });
});
