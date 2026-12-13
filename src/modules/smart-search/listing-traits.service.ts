import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import {
  TRAITS_SYSTEM,
  TRAITS_TOOL,
  sanitizeTraits,
  traitHash,
  traitPrompt,
  type ListingTraits,
  type TraitSource,
} from './listing-traits';

const BATCH = 60;
const PARALLEL = 4;
const TIMEOUT_MS = 20_000;

interface Row extends TraitSource {
  id: string;
  ai_traits_hash: string | null;
}

/**
 * Keeps every active listing's traits current: new listings, and any listing
 * whose text changed since it was last read. Runs every 10 minutes; a listing
 * whose text is unchanged is never sent to Claude again.
 */
@Injectable()
export class ListingTraitsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ListingTraitsService.name);
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  /** After a deploy, catch up on every listing that needs reading, then rely on the cron. */
  onApplicationBootstrap(): void {
    setTimeout(() => void this.catchUp(), 20_000).unref();
  }

  private async catchUp(): Promise<void> {
    for (let i = 0; i < 40; i++) {
      const r = await this.tagPending();
      if (r.read + r.unchanged === 0) return;
    }
  }

  @Cron('*/10 * * * *')
  async tick(): Promise<void> {
    await this.tagPending();
  }

  /** Tag up to one batch. Returns how many listings were read by Claude. */
  async tagPending(
    limit = BATCH,
  ): Promise<{ read: number; unchanged: number; failed: number }> {
    const key = this.config.get<string>('ANTHROPIC_API_KEY');
    const out = { read: 0, unchanged: 0, failed: 0 };
    if (!key || this.running) return out;
    this.running = true;
    try {
      const rows: Row[] = await this.dataSource.query(
        `SELECT id, title, description, highlight,
                listing_category AS "listingCategory", listing_sub_type AS "listingSubType",
                property_type AS "propertyType", city, state,
                guest_capacity AS "guestCapacity", number_of_stalls AS "numberOfStalls",
                number_of_paddocks AS "numberOfPaddocks", max_trailer_length AS "maxTrailerLength",
                horse_space AS "horseSpace", amenities, rules, details, ai_traits_hash
           FROM properties
          WHERE status = 'active' AND deleted_at IS NULL
            AND (ai_traits_at IS NULL OR updated_at > ai_traits_at)
          ORDER BY ai_traits_at NULLS FIRST, updated_at DESC
          LIMIT $1`,
        [limit],
      );
      const model =
        this.config.get<string>('SMART_SEARCH_MODEL') ?? 'claude-haiku-5-5';
      let stop = false;
      for (let i = 0; i < rows.length && !stop; i += PARALLEL) {
        await Promise.all(
          rows.slice(i, i + PARALLEL).map(async (r) => {
            const hash = traitHash(r);
            if (hash === r.ai_traits_hash) {
              await this.dataSource.query(
                `UPDATE properties SET ai_traits_at = now() WHERE id = $1`,
                [r.id],
              );
              out.unchanged++;
              return;
            }
            const traits = await this.read(r, key, model);
            if (traits === 'stop') {
              stop = true;
              out.failed++;
              return;
            }
            if (!traits) {
              out.failed++;
              return;
            }
            await this.dataSource.query(
              `UPDATE properties SET ai_traits = $2::jsonb, ai_traits_hash = $3, ai_traits_at = now()
                WHERE id = $1`,
              [r.id, JSON.stringify(traits), hash],
            );
            out.read++;
          }),
        );
      }
      if (rows.length)
        this.logger.log(
          `Listing traits: ${out.read} read, ${out.unchanged} unchanged, ${out.failed} failed`,
        );
      return out;
    } finally {
      this.running = false;
    }
  }

  /** null = this listing failed; 'stop' = the API itself is refusing, try later. */
  private async read(
    r: TraitSource,
    key: string,
    model: string,
  ): Promise<ListingTraits | null | 'stop'> {
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key.replace(/\s+/g, ''),
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        body: JSON.stringify({
          model,
          max_tokens: 600,
          system: TRAITS_SYSTEM,
          tools: [TRAITS_TOOL],
          tool_choice: { type: 'tool', name: TRAITS_TOOL.name },
          messages: [{ role: 'user', content: traitPrompt(r) }],
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: { type?: string; message?: string };
        } | null;
        this.logger.warn(
          `Listing traits call failed: ${res.status} ${err?.error?.type ?? ''} ${(err?.error?.message ?? '').slice(0, 200)}`,
        );
        return res.status === 401 ||
          res.status === 403 ||
          res.status === 429 ||
          res.status >= 500
          ? 'stop'
          : null;
      }
      const body = (await res.json()) as {
        content?: Array<{ type: string; input?: unknown }>;
      };
      const input = body.content?.find((c) => c.type === 'tool_use')?.input;
      if (!input || typeof input !== 'object') return null;
      return sanitizeTraits(input as Record<string, unknown>);
    } catch (e) {
      this.logger.warn(`Listing traits call failed: ${(e as Error).name}`);
      return null;
    }
  }
}
