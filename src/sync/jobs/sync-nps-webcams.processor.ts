import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkWebcam } from '../../parks/entities/park-webcam.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsWebcamResponseItem } from '../nps/nps.types';

export const SYNC_NPS_WEBCAMS_QUEUE = 'sync-nps-webcams';

export async function upsertNpsWebcam(
  repo: Repository<ParkWebcam>,
  parksRepo: Repository<Park>,
  item: NpsWebcamResponseItem,
): Promise<ParkWebcam | null> {
  const parkCode = item.parkCode ?? item.relatedParks?.[0]?.parkCode;
  if (!parkCode) return null;
  const park = await parksRepo.findOne({ where: { parkCode } });
  if (!park) return null;
  const next: Partial<ParkWebcam> = {
    parkId: park.id,
    npsId: item.id,
    title: item.title,
    description: item.description ?? null,
    imageUrl: item.imageUrl ?? null,
    streamUrl: item.streamUrl ?? null,
    isStreaming: !!item.isStreaming && !!item.streamUrl,
    status: item.status ?? 'Active',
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

@Processor(SYNC_NPS_WEBCAMS_QUEUE)
export class SyncNpsWebcamsProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsWebcamsProcessor.name);

  constructor(
    @InjectRepository(ParkWebcam)
    private readonly webcams: Repository<ParkWebcam>,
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
      const res = await this.nps.listWebcams({ start, limit });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.webcams.exists({
          where: { npsId: item.id },
        });
        const result = await upsertNpsWebcam(this.webcams, this.parks, item);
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
      const r = await this.webcams
        .createQueryBuilder()
        .update(ParkWebcam)
        .set({ isActive: false })
        .where('nps_id NOT IN (:...seen) AND is_active = true', {
          seen: Array.from(seen),
        })
        .execute();
      deactivated = r.affected ?? 0;
    }

    this.logger.log(
      `sync_nps_webcams complete: added=${added} updated=${updated} deactivated=${deactivated}`,
    );
    return { added, updated, deactivated };
  }
}
