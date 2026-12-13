import { describe, expect, it } from '@jest/globals';
import { FIRST_RESPONSE_TARGET_HOURS } from './attention.types';
import { compareFeed, feedPriority } from './feed.priority';
import type { FeedItem } from './feed.types';

describe('feedPriority', () => {
  it('makes money that failed to move high, however new', () => {
    expect(feedPriority({ kind: 'refund', ageHours: 1, failed: true })).toBe(
      'high',
    );
    expect(feedPriority({ kind: 'payout', ageHours: 0, failed: true })).toBe(
      'high',
    );
  });

  it('makes a repeat report high', () => {
    expect(feedPriority({ kind: 'report', ageHours: 2, repeat: true })).toBe(
      'high',
    );
  });

  it('makes an unanswered support ticket high once it passes the first-response target', () => {
    expect(
      feedPriority({
        kind: 'support',
        ageHours: FIRST_RESPONSE_TARGET_HOURS,
        awaitingFirstResponse: true,
      }),
    ).toBe('high');
    expect(
      feedPriority({
        kind: 'support',
        ageHours: FIRST_RESPONSE_TARGET_HOURS - 1,
        awaitingFirstResponse: true,
      }),
    ).toBe('low');
  });

  it('keeps an answered support ticket to the normal age rule, however old', () => {
    // 107 days unanswered used to read as "high" from age alone; once it has
    // a first reply it is no longer past a target it already met, so age is
    // all that is left — old enough for medium, nothing more.
    expect(
      feedPriority({
        kind: 'support',
        ageHours: 107 * 24,
        awaitingFirstResponse: false,
      }),
    ).toBe('medium');
  });

  it('makes anything else older than a day medium, and newer low', () => {
    expect(feedPriority({ kind: 'identity', ageHours: 25 })).toBe('medium');
    expect(feedPriority({ kind: 'listing', ageHours: 23 })).toBe('low');
  });
});

const item = (over: Partial<FeedItem>): FeedItem => ({
  kind: 'identity',
  id: 'x',
  title: 't',
  subtitle: 's',
  href: '/h',
  ageHours: 1,
  priority: 'low',
  ...over,
});

describe('compareFeed', () => {
  it('puts higher priority first, then the oldest', () => {
    const sorted = [
      item({ id: 'low-old', priority: 'low', ageHours: 20 }),
      item({ id: 'high-new', priority: 'high', ageHours: 1 }),
      item({ id: 'medium', priority: 'medium', ageHours: 30 }),
      item({ id: 'high-old', priority: 'high', ageHours: 50 }),
    ].sort(compareFeed);
    expect(sorted.map((i) => i.id)).toEqual([
      'high-old',
      'high-new',
      'medium',
      'low-old',
    ]);
  });
});
