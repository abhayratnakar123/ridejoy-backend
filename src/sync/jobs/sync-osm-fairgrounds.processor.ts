import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Fairground } from '../../fairgrounds/entities/fairground.entity';
import { US_STATE_NAMES } from '../../parks/us-states';
import { OverpassClient } from '../osm/overpass.client';
import { FairgroundCandidate, fairgroundSlug, pickFairgrounds } from '../osm/fairground-helpers';

export const SYNC_OSM_FAIRGROUNDS_QUEUE = 'sync-osm-fairgrounds';

export interface OsmFairgroundsJobData {
  /** Two-letter codes; absent or empty means every state. */
  states?: string[];
}

export interface OsmFairgroundsResult {
  states: number;
  added: number;
  updated: number;
  skippedEdited: number;
  skippedNearExisting: number;
  failedStates: string[];
}

/** An imported point this close to an existing row is that row, not a new fairground. */
const NEAR_EXISTING_METERS = 1500;

/**
 * Imports fairgrounds from OpenStreetMap, a state at a time.
 *
 * New rows arrive unpublished for an admin to review. Rows an admin has
 * edited (`manually_edited`) or archived are never touched, and nothing is
 * ever deleted — a fairground missing from OSM this month is still a
 * fairground.
 */
export async function upsertFairgroundCandidate(
  repo: Repository<Fairground>,
  c: FairgroundCandidate,
  state: string,
): Promise<'added' | 'updated' | 'skippedEdited' | 'skippedNearExisting'> {
  const existing = await repo.findOne({ where: { osmId: c.osmId } });
  if (existing) {
    if (existing.manuallyEdited || existing.archivedAt) return 'skippedEdited';
    await repo.update(
      { id: existing.id },
      {
        name: c.name,
        location: { lat: c.lat, lng: c.lng },
        streetAddress: c.streetAddress ?? existing.streetAddress,
        city: c.city ?? existing.city,
        zip: c.zip ?? existing.zip,
        websiteUrl: c.websiteUrl ?? existing.websiteUrl,
        phone: c.phone ?? existing.phone,
        osmRaw: c.raw,
      } as Parameters<typeof repo.update>[1],
    );
    return 'updated';
  }

  // Already listed another way (typed in, seeded from the state-fairs list,
  // or the same place under an older OSM id): leave it to the admin.
  const near = await repo
    .createQueryBuilder('f')
    .where('f.location IS NOT NULL')
    .andWhere(
      'ST_DWithin(f.location, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :meters)',
      { lat: c.lat, lng: c.lng, meters: NEAR_EXISTING_METERS },
    )
    .getCount();
  if (near > 0) return 'skippedNearExisting';

  const base = fairgroundSlug(c.name, state);
  let slug = base;
  for (let n = 2; await repo.exists({ where: { slug } }); n++) slug = `${base}-${n}`;

  await repo.save(
    repo.create({
      slug,
      name: c.name,
      state,
      location: { lat: c.lat, lng: c.lng },
      streetAddress: c.streetAddress,
      city: c.city,
      zip: c.zip,
      websiteUrl: c.websiteUrl,
      phone: c.phone,
      source: 'osm',
      osmId: c.osmId,
      osmRaw: c.raw,
      published: false,
    }),
  );
  return 'added';
}

@Processor(SYNC_OSM_FAIRGROUNDS_QUEUE)
export class SyncOsmFairgroundsProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncOsmFairgroundsProcessor.name);
  private readonly overpass = new OverpassClient();

  constructor(@InjectRepository(Fairground) private readonly repo: Repository<Fairground>) {
    super();
  }

  async process(job: Job<OsmFairgroundsJobData>): Promise<OsmFairgroundsResult> {
    const requested = job.data?.states?.filter((s) => US_STATE_NAMES[s]) ?? [];
    const states = requested.length ? requested : Object.keys(US_STATE_NAMES);
    const result: OsmFairgroundsResult = {
      states: states.length,
      added: 0,
      updated: 0,
      skippedEdited: 0,
      skippedNearExisting: 0,
      failedStates: [],
    };

    for (const [i, state] of states.entries()) {
      try {
        const candidates = pickFairgrounds(await this.overpass.fetchFairgroundsInState(state));
        for (const c of candidates) {
          result[await upsertFairgroundCandidate(this.repo, c, state)]++;
        }
        this.logger.log(`osm fairgrounds ${state}: ${candidates.length} candidates`);
      } catch (e) {
        // One busy or failing state must not sink the other forty-nine.
        result.failedStates.push(state);
        this.logger.warn(`osm fairgrounds ${state} failed: ${(e as Error).message}`);
      }
      await job.updateProgress(Math.round(((i + 1) / states.length) * 100));
    }

    this.logger.log(`sync_osm_fairgrounds complete: ${JSON.stringify(result)}`);
    return result;
  }
}
