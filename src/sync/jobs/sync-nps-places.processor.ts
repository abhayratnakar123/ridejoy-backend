import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkPlace } from '../../parks/entities/park-place.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsPlaceResponseItem } from '../nps/nps.types';

export const SYNC_NPS_PLACES_QUEUE = 'sync-nps-places';

export async function upsertNpsPlace(
  repo: Repository<ParkPlace>,
  parksRepo: Repository<Park>,
  item: NpsPlaceResponseItem,
): Promise<ParkPlace | null> {
  // NPS /places carries no `parkCode` field — use relatedParks[0].parkCode.
  // (NpsPlaceResponseItem currently doesn't model relatedParks; cast through unknown.)
  const related = (
    item as unknown as { relatedParks?: Array<{ parkCode?: string }> }
  ).relatedParks;
  const parkCode = item.parkCode ?? related?.[0]?.parkCode;
  if (!parkCode) return null;
  const park = await parksRepo.findOne({ where: { parkCode } });
  if (!park) return null;
  const location =
    item.latitude && item.longitude
      ? { lat: parseFloat(item.latitude), lng: parseFloat(item.longitude) }
      : null;
  const next: Partial<ParkPlace> = {
    parkId: park.id,
    npsId: item.id,
    title: item.title,
    bodyText: item.bodyText ?? null,
    listingDescription: item.listingDescription ?? null,
    location,
    amenities: item.amenities ?? [],
    tags: item.tags ?? [],
    isActive: true,
    npsRaw: item,
  };
  const existing = await repo.findOne({ where: { npsId: item.id } });
  if (existing) {
    await repo.update(
      { id: existing.id },
      next as Parameters<typeof repo.update>[1],
    );
    return repo.findOneByOrFail({ id: existing.id });
  }
  return repo.save(repo.create(next));
}

@Processor(SYNC_NPS_PLACES_QUEUE)
export class SyncNpsPlacesProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsPlacesProcessor.name);

  constructor(
    @InjectRepository(ParkPlace) private readonly places: Repository<ParkPlace>,
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    @Inject(NpsClient) private readonly nps: NpsClient,
  ) {
    super();
  }

  async process(
    _job: Job,
  ): Promise<{ added: number; updated: number; deactivated: number }> {
    let start = 0;
    const limit = 50;
    let total = 0;
    let added = 0;
    let updated = 0;
    const seen = new Set<string>();

    while (true) {
      const res = await this.nps.listPlaces({ start, limit });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.places.exists({ where: { npsId: item.id } });
        const result = await upsertNpsPlace(this.places, this.parks, item);
        if (result === null) continue;
        seen.add(item.id);
        existed ? updated++ : added++;
      }
      if (res.rateLimitRemaining !== null && res.rateLimitRemaining < 5) {
        this.logger.warn(
          `NPS rate-limit headroom low (${res.rateLimitRemaining}); pausing 60s`,
        );
        await new Promise((r) => setTimeout(r, 60_000));
      }
      start += res.data.length;
      if (start >= total || res.data.length === 0) break;
    }

    let deactivated = 0;
    if (seen.size > 0) {
      const r = await this.places
        .createQueryBuilder()
        .update(ParkPlace)
        .set({ isActive: false })
        .where('nps_id NOT IN (:...seen) AND is_active = true', {
          seen: Array.from(seen),
        })
        .execute();
      deactivated = r.affected ?? 0;
    }

    this.logger.log(
      `sync_nps_places complete: added=${added} updated=${updated} deactivated=${deactivated}`,
    );
    return { added, updated, deactivated };
  }
}
