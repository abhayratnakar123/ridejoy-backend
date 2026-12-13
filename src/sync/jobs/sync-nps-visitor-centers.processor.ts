import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkVisitorCenter } from '../../parks/entities/park-visitor-center.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsVisitorCenterResponseItem } from '../nps/nps.types';

export const SYNC_NPS_VISITOR_CENTERS_QUEUE = 'sync-nps-visitor-centers';

export async function upsertNpsVisitorCenter(
  repo: Repository<ParkVisitorCenter>,
  parksRepo: Repository<Park>,
  item: NpsVisitorCenterResponseItem,
): Promise<ParkVisitorCenter | null> {
  const park = await parksRepo.findOne({ where: { parkCode: item.parkCode } });
  if (!park) return null;
  const location =
    item.latitude && item.longitude
      ? { lat: parseFloat(item.latitude), lng: parseFloat(item.longitude) }
      : null;
  const next: Partial<ParkVisitorCenter> = {
    parkId: park.id,
    npsId: item.id,
    name: item.name,
    description: item.description ?? null,
    url: item.url ?? null,
    location,
    operatingHours: item.operatingHours ?? null,
    addresses: item.addresses ?? null,
    directionsInfo: item.directionsInfo ?? null,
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

@Processor(SYNC_NPS_VISITOR_CENTERS_QUEUE)
export class SyncNpsVisitorCentersProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsVisitorCentersProcessor.name);

  constructor(
    @InjectRepository(ParkVisitorCenter)
    private readonly visitorCenters: Repository<ParkVisitorCenter>,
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
      const res = await this.nps.listVisitorCenters({ start, limit });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.visitorCenters.exists({
          where: { npsId: item.id },
        });
        const result = await upsertNpsVisitorCenter(
          this.visitorCenters,
          this.parks,
          item,
        );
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
      const r = await this.visitorCenters
        .createQueryBuilder()
        .update(ParkVisitorCenter)
        .set({ isActive: false })
        .where('nps_id NOT IN (:...seen) AND is_active = true', {
          seen: Array.from(seen),
        })
        .execute();
      deactivated = r.affected ?? 0;
    }

    this.logger.log(
      `sync_nps_visitor_centers complete: added=${added} updated=${updated} deactivated=${deactivated}`,
    );
    return { added, updated, deactivated };
  }
}
