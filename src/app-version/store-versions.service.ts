import { Injectable, Logger } from '@nestjs/common';

/** Where to ask each store what version is live right now. */
const IOS_APP_ID = '6760174719';
const ANDROID_PACKAGE = 'com.app.ridejoy';

/** Store pages change slowly; asking once an hour is plenty. */
export const STORE_VERSION_CACHE_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5_000;

export type StoreVersions = { ios: string | null; android: string | null };

/**
 * Reads the version that is actually live in the App Store and on Google Play,
 * so the app's "please update" prompt follows the stores by itself and nobody
 * has to remember to type version numbers. Any failure returns null for that
 * store, and callers fall back to the numbers saved in admin.
 */
@Injectable()
export class StoreVersionsService {
  private readonly logger = new Logger(StoreVersionsService.name);
  private cache: { value: StoreVersions; expiresAt: number } | null = null;
  private inFlight: Promise<StoreVersions> | null = null;

  async live(): Promise<StoreVersions> {
    const now = Date.now();
    if (this.cache && this.cache.expiresAt > now) return this.cache.value;
    if (this.inFlight) return this.inFlight;
    this.inFlight = (async () => {
      const [ios, android] = await Promise.all([
        this.ios().catch((e: Error) => this.fail('App Store', e)),
        this.android().catch((e: Error) => this.fail('Google Play', e)),
      ]);
      // Keep a store's last good answer if this read failed.
      const value = {
        ios: ios ?? this.cache?.value.ios ?? null,
        android: android ?? this.cache?.value.android ?? null,
      };
      this.cache = { value, expiresAt: Date.now() + STORE_VERSION_CACHE_MS };
      return value;
    })().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** Apple's public lookup API. */
  private async ios(): Promise<string | null> {
    const res = await fetchWithTimeout(
      `https://itunes.apple.com/lookup?id=${IOS_APP_ID}&country=us`,
    );
    const body = (await res.json()) as { results?: { version?: unknown }[] };
    return cleanVersion(body.results?.[0]?.version);
  }

  /** Google has no public API, so read the version from the listing page. */
  private async android(): Promise<string | null> {
    const res = await fetchWithTimeout(
      `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}&hl=en&gl=us`,
    );
    return parsePlayVersion(await res.text());
  }

  private fail(store: string, e: Error): null {
    this.logger.warn(`Could not read the live ${store} version: ${e.message}`);
    return null;
  }
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ac.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 RideJoy version check' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(t);
  }
}

/** "1.0.7" stays; anything that isn't a dotted version becomes null. */
export function cleanVersion(v: unknown): string | null {
  return typeof v === 'string' && /^\d+(\.\d+){0,3}$/.test(v.trim())
    ? v.trim()
    : null;
}

/** Play embeds the current version as [[["1.1.1"]] in the page data. */
export function parsePlayVersion(html: string): string | null {
  const m = /\[\[\["(\d+(?:\.\d+){1,3})"\]\]/.exec(html);
  return m ? cleanVersion(m[1]) : null;
}
