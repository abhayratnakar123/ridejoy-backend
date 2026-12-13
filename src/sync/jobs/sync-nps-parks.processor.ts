import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkPhoto } from '../../parks/entities/park-photo.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsParkResponseItem } from '../nps/nps.types';

export const SYNC_NPS_PARKS_QUEUE = 'sync-nps-parks';
const PARK_FIELDS = [
  'images',
  'activities',
  'topics',
  'contacts',
  'entranceFees',
  'entrancePasses',
  'fees',
  'operatingHours',
  'addresses',
  'multimedia',
  'weatherInfo',
  'directionsInfo',
  'directionsUrl',
];

/**
 * A park the sync must leave alone: an admin has locked it (owns its fields
 * and photos) or archived it (the sync would otherwise revive it with
 * is_active=true).
 */
export function isSyncFrozen(
  park: Partial<Pick<Park, 'manuallyManaged' | 'archivedAt'>>,
): boolean {
  // A freshly inserted row may not carry its column defaults yet, so treat
  // missing values as "not locked, not archived".
  return park.manuallyManaged === true || (park.archivedAt ?? null) !== null;
}

export async function upsertNpsPark(
  repo: Repository<Park>,
  item: NpsParkResponseItem,
): Promise<Park> {
  const states = item.states
    ? item.states
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const location =
    item.latitude && item.longitude
      ? { lat: parseFloat(item.latitude), lng: parseFloat(item.longitude) }
      : null;
  const hasHorseActivity =
    Array.isArray(item.activities) &&
    item.activities.some((a) => /horse|equestrian|riding/i.test(a.name));

  const existing = await repo.findOne({ where: { parkCode: item.parkCode } });
  if (existing && isSyncFrozen(existing)) {
    // Keep the raw payload fresh on a locked park so what NPS changed can
    // still be seen; never touch an archived one.
    if ((existing.archivedAt ?? null) === null) {
      await repo.update(
        { id: existing.id },
        { npsRaw: item } as Parameters<typeof repo.update>[1],
      );
    }
    return existing;
  }
  const next: Partial<Park> = {
    parkCode: item.parkCode,
    npsId: item.id,
    fullName: item.fullName,
    name: item.name ?? null,
    designation: item.designation ?? null,
    description: item.description ?? null,
    states,
    location,
    directionsInfo: item.directionsInfo ?? null,
    directionsUrl: item.directionsUrl ?? null,
    weatherInfo: item.weatherInfo ?? null,
    npsUrl: item.url ?? null,
    operatingHours: item.operatingHours ?? null,
    contacts: item.contacts ?? null,
    entranceFees: item.entranceFees ?? null,
    entrancePasses: item.entrancePasses ?? null,
    addresses: item.addresses ?? null,
    activities: item.activities ?? null,
    topics: item.topics ?? null,
    hasHorseActivity,
    isActive: true,
    npsRaw: item,
  };
  if (existing) {
    await repo.update(
      { id: existing.id },
      next as Parameters<typeof repo.update>[1],
    );
    return await repo.findOneByOrFail({ id: existing.id });
  }
  const created = repo.create(next);
  return repo.save(created);
}

@Processor(SYNC_NPS_PARKS_QUEUE)
export class SyncNpsParksProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsParksProcessor.name);

  constructor(
    @InjectRepository(Park) private readonly repo: Repository<Park>,
    @InjectRepository(ParkPhoto) private readonly photos: Repository<ParkPhoto>,
    @Inject(NpsClient) private readonly nps: NpsClient,
  ) {
    super();
  }

  async process(
    _job: Job,
  ): Promise<{ added: number; updated: number; total: number }> {
    let start = 0;
    const limit = 50;
    let total = 0;
    let added = 0;
    let updated = 0;
    const seen = new Set<string>();
    let completedFully = false;

    while (true) {
      const res = await this.nps.listParks({
        start,
        limit,
        fields: PARK_FIELDS,
      });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.repo.exists({
          where: { parkCode: item.parkCode },
        });
        const park = await upsertNpsPark(this.repo, item);
        seen.add(item.parkCode);
        existed ? updated++ : added++;

        // A locked or archived park keeps the photos an admin arranged.
        if (isSyncFrozen(park)) continue;

        // Only delete NPS-sourced photos (r2_path IS NULL).
        // Admin-uploaded photos (r2_path IS NOT NULL) are intentionally preserved.
        await this.photos
          .createQueryBuilder()
          .delete()
          .where('park_id = :parkId AND r2_path IS NULL', { parkId: park.id })
          .execute();
        if (Array.isArray(item.images) && item.images.length > 0) {
          const rows = item.images.map((img, i) =>
            this.photos.create({
              parkId: park.id,
              r2Path: null,
              npsSourceUrl: img.url,
              credit: img.credit ?? null,
              caption: img.caption ?? null,
              altText: img.altText ?? null,
              sortOrder: i,
            }),
          );
          await this.photos.save(rows);
        }
      }
      if (res.rateLimitRemaining !== null && res.rateLimitRemaining < 5) {
        this.logger.warn(
          `NPS rate-limit headroom low: ${res.rateLimitRemaining}; pausing 60s`,
        );
        await new Promise((r) => setTimeout(r, 60_000));
      }
      start += res.data.length;
      if (start >= total) { completedFully = true; break; }
      if (res.data.length === 0) break;
    }

    // Only soft-delete parks absent from NPS if the full sync finished.
    // A partial run (interrupted deploy, empty page mid-way) must not touch active parks.
    if (completedFully && seen.size > 0) {
      await this.repo
        .createQueryBuilder()
        .update(Park)
        .set({ isActive: false })
        .where(
          'park_code NOT IN (:...seen) AND nps_id IS NOT NULL AND manually_managed = false AND archived_at IS NULL',
          { seen: Array.from(seen) },
        )
        .execute();
    }

    this.logger.log(
      `sync_nps_parks complete: added=${added} updated=${updated} total=${total} fullyCompleted=${completedFully}`,
    );
    return { added, updated, total };
  }
}
