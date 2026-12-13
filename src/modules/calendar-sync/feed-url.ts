import { lookup } from 'dns/promises';
import { isIP } from 'net';

/**
 * Calendar links come from hosts, so the server fetches addresses it didn't
 * choose. Only public https/http hosts are allowed: never anything that
 * resolves inside our own network.
 */

export class FeedUrlError extends Error {}

/** `webcal://` is just `https://` for calendar apps. */
export function normalizeFeedUrl(raw: string): URL {
  const trimmed = raw.trim().replace(/^webcals?:\/\//i, 'https://');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new FeedUrlError(
      'That doesn’t look like a calendar link. Copy the whole link, starting with https://',
    );
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new FeedUrlError('Calendar links start with https://');
  }
  if (url.username || url.password) {
    throw new FeedUrlError(
      'That link can’t be used. Copy the calendar link again from the other site.',
    );
  }
  return url;
}

function privateV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return privateV4(ip);
  const v6 = ip.toLowerCase();
  if (v6 === '::' || v6 === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return privateV4(mapped[1]);
  return /^(fc|fd|fe8|fe9|fea|feb)/.test(v6);
}

export async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.local$|\.internal$/i.test(host)) {
    throw new FeedUrlError(
      'That calendar link isn’t reachable from the internet.',
    );
  }
  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true }).catch(() => {
        throw new FeedUrlError(
          'We couldn’t find that website. Check the link and try again.',
        );
      });
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new FeedUrlError(
      'That calendar link isn’t reachable from the internet.',
    );
  }
}

const MAX_BYTES = 5 * 1024 * 1024;

/** Downloads a calendar, following up to 3 redirects, each one re-checked. */
export async function fetchCalendar(
  raw: string,
  timeoutMs = 15_000,
): Promise<string> {
  let url = normalizeFeedUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'user-agent': 'RideJoy-CalendarSync/1.0',
        accept: 'text/calendar, */*',
      },
    }).catch((e: unknown) => {
      throw new FeedUrlError(
        e instanceof Error && e.name === 'TimeoutError'
          ? 'The other site took too long to answer. We’ll keep trying.'
          : 'We couldn’t reach that calendar. We’ll keep trying.',
      );
    });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      if (!next) break;
      url = normalizeFeedUrl(new URL(next, url).toString());
      continue;
    }
    if (res.status === 404 || res.status === 410) {
      throw new FeedUrlError(
        'The other site says this calendar link no longer exists. Copy a fresh link from it.',
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new FeedUrlError(
        'The other site won’t share this calendar. Use its “export” or “iCal” link.',
      );
    }
    if (!res.ok)
      throw new FeedUrlError(
        `The other site had a problem (${res.status}). We’ll keep trying.`,
      );
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_BYTES)
      throw new FeedUrlError('That calendar is too large to sync.');
    const text = await res.text();
    if (text.length > MAX_BYTES)
      throw new FeedUrlError('That calendar is too large to sync.');
    if (!/BEGIN:VCALENDAR/i.test(text)) {
      throw new FeedUrlError(
        'That link opens a web page, not a calendar. Look for the “export” or “iCal” link ending in .ics',
      );
    }
    return text;
  }
  throw new FeedUrlError('That calendar link redirects too many times.');
}
