import { isBotUserAgent } from './bot-user-agent';
import { isTravelerSearch } from '../../modules/traveler-listings/traveler-listings.controller';
import type { Request } from 'express';

const req = (headers: Record<string, string>) =>
  ({ headers }) as unknown as Request;
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('isBotUserAgent', () => {
  it('flags robots and scripts', () => {
    expect(
      isBotUserAgent(
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      ),
    ).toBe(true);
    expect(isBotUserAgent('facebookexternalhit/1.1')).toBe(true);
    expect(isBotUserAgent('node')).toBe(true);
    expect(isBotUserAgent(undefined)).toBe(true);
  });
  it('keeps phones, browsers and the app', () => {
    expect(isBotUserAgent(IPHONE)).toBe(false);
    expect(
      isBotUserAgent('RideJoy/92 CFNetwork/1568.200.51 Darwin/24.1.0'),
    ).toBe(false);
    expect(isBotUserAgent('okhttp/4.12.0')).toBe(false);
  });
});

describe('isTravelerSearch', () => {
  it('skips website page renders', () => {
    expect(
      isTravelerSearch(
        req({ 'x-ridejoy-render': 'page', 'user-agent': 'node' }),
      ),
    ).toBe(false);
  });
  it('judges website searches by the visitor browser, not the server', () => {
    expect(
      isTravelerSearch(req({ 'x-visitor-ua': IPHONE, 'user-agent': 'node' })),
    ).toBe(true);
    expect(
      isTravelerSearch(
        req({ 'x-visitor-ua': 'Googlebot/2.1', 'user-agent': 'node' }),
      ),
    ).toBe(false);
  });
  it('counts app searches', () => {
    expect(
      isTravelerSearch(
        req({ 'user-agent': 'RideJoy/92 CFNetwork/1568 Darwin/24.1.0' }),
      ),
    ).toBe(true);
  });
});
