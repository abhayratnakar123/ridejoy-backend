import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkCampground } from '../../parks/entities/park-campground.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsCampgroundResponseItem } from '../nps/nps.types';
import { isSyncFrozen } from './sync-nps-parks.processor';

export const SYNC_NPS_CAMPGROUNDS_QUEUE = 'sync-nps-campgrounds';

const CG_FIELDS = [
  'images',
  'amenities',
  'accessibility',
  'fees',
  'operatingHours',
  'addresses',
  'reservationInfo',
  'reservationUrl',
];

function toInt(v: string | undefined): number {
  if (!v) return 0;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
}

export async function upsertNpsCampground(
  repo: Repository<ParkCampground>,
  parksRepo: Repository<Park>,
  item: NpsCampgroundResponseItem,
): Promise<ParkCampground | null> {
  const park = await parksRepo.findOne({ where: { parkCode: item.parkCode } });
  if (!park) return null;
  const location =
    item.latitude && item.longitude
      ? { lat: parseFloat(item.latitude), lng: parseFloat(item.longitude) }
      : null;
  const sites = item.campsites ?? {};
  const next: Partial<ParkCampground> = {
    parkId: park.id,
    npsId: item.id,
    name: item.name,
    description: item.description ?? null,
    url: item.url ?? null,
    location,
    totalSites: toInt(sites.totalSites),
    horseSites: toInt(sites.horse),
    groupSites: toInt(sites.group),
    tentOnlySites: toInt(sites.tentOnly),
    electricalHookupSites: toInt(sites.electricalHookups),
    rvOnlySites: toInt(sites.rvOnly),
    walkBoatSites: toInt(sites.walkBoatTo),
    otherSites: toInt(sites.other),
    amenities: item.amenities ?? null,
    accessibility: item.accessibility ?? null,
    fees: item.fees ?? null,
    reservationInfo: item.reservationInfo ?? null,
    reservationUrl: item.reservationUrl ?? null,
    operatingHours: item.operatingHours ?? null,
    addresses: item.addresses ?? null,
    isActive: true,
    npsRaw: item,
  };
  const existing = await repo.findOne({ where: { npsId: item.id } });
  // On a locked park an admin owns the campgrounds: keep their edits. New
  // NPS campgrounds still arrive, as rows the admin can then adjust.
  if (existing && isSyncFrozen(park)) return existing;
  if (existing) {
    await repo.update(
      { id: existing.id },
      next as Parameters<typeof repo.update>[1],
    );
    return repo.findOneByOrFail({ id: existing.id });
  }
  return repo.save(repo.create(next));
}

/**
 * `has_horse_camping` follows the park's active campgrounds: true when any of
 * them has a horse site. Shared with the admin campground editor, so a hand
 * edit keeps the flag honest the same way the sync does.
 */
export async function recomputeHasHorseCamping(
  campgrounds: Repository<ParkCampground>,
  parks: Repository<Park>,
  parkId: string,
): Promise<boolean> {
  const max = await campgrounds
    .createQueryBuilder('c')
    .select('COALESCE(MAX(c.horse_sites), 0)', 'max')
    .where('c.park_id = :parkId AND c.is_active = true', { parkId })
    .getRawOne<{ max: string }>();
  const hasHorse = parseInt(max?.max ?? '0', 10) > 0;
  await parks.update({ id: parkId }, { hasHorseCamping: hasHorse });
  return hasHorse;
}

@Processor(SYNC_NPS_CAMPGROUNDS_QUEUE)
export class SyncNpsCampgroundsProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsCampgroundsProcessor.name);

  constructor(
    @InjectRepository(ParkCampground)
    private readonly campgrounds: Repository<ParkCampground>,
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    @Inject(NpsClient) private readonly nps: NpsClient,
  ) {
    super();
  }

  async process(_job: Job): Promise<{
    added: number;
    updated: number;
    deactivated: number;
    parksUpdated: number;
  }> {
    let start = 0;
    const limit = 50;
    let total = 0;
    let added = 0;
    let updated = 0;
    const seen = new Set<string>();
    const parksTouched = new Set<string>();

    while (true) {
      const res = await this.nps.listCampgrounds({
        start,
        limit,
        fields: CG_FIELDS,
      });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.campgrounds.exists({
          where: { npsId: item.id },
        });
        const result = await upsertNpsCampground(
          this.campgrounds,
          this.parks,
          item,
        );
        if (result === null) continue;
        seen.add(item.id);
        parksTouched.add(result.parkId);
        existed ? updated++ : added++;
      }
      if (res.rateLimitRemaining !== null && res.rateLimitRemaining < 5) {
        this.logger.warn(
          `Rate-limit headroom low (${res.rateLimitRemaining}); pausing 60s`,
        );
        await new Promise((r) => setTimeout(r, 60_000));
      }
      start += res.data.length;
      if (start >= total || res.data.length === 0) break;
    }

    let deactivated = 0;
    if (seen.size > 0) {
      const result = await this.campgrounds
        .createQueryBuilder()
        .update(ParkCampground)
        .set({ isActive: false })
        // Admin-added rows (nps_id NULL) and locked parks' rows are the
        // admin's, not the feed's, so a missing NPS entry says nothing.
        .where(
          `nps_id IS NOT NULL AND nps_id NOT IN (:...seen) AND is_active = true
           AND park_id NOT IN (SELECT id FROM parks WHERE manually_managed = true OR archived_at IS NOT NULL)`,
          { seen: Array.from(seen) },
        )
        .execute();
      deactivated = result.affected ?? 0;
    }

    // Recompute has_horse_camping for each park touched, except locked ones
    // whose flag the admin sets.
    let parksUpdated = 0;
    for (const parkId of parksTouched) {
      const park = await this.parks.findOne({ where: { id: parkId } });
      if (!park || isSyncFrozen(park)) continue;
      await recomputeHasHorseCamping(this.campgrounds, this.parks, parkId);
      parksUpdated++;
    }

    this.logger.log(
      `sync_nps_campgrounds complete: added=${added} updated=${updated} deactivated=${deactivated} parksUpdated=${parksUpdated}`,
    );
    return { added, updated, deactivated, parksUpdated };
  }
}
