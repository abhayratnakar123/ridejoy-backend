import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkThingToDo } from '../../parks/entities/park-thing-to-do.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsThingToDoResponseItem } from '../nps/nps.types';

export const SYNC_NPS_THINGS_TO_DO_QUEUE = 'sync-nps-things-to-do';

export async function upsertNpsThingToDo(
  repo: Repository<ParkThingToDo>,
  parksRepo: Repository<Park>,
  item: NpsThingToDoResponseItem,
): Promise<ParkThingToDo | null> {
  // NPS /thingstodo carries no `parkCode` field — use relatedParks[0].parkCode.
  const related = (
    item as unknown as { relatedParks?: Array<{ parkCode?: string }> }
  ).relatedParks;
  const parkCode = item.parkCode ?? related?.[0]?.parkCode;
  if (!parkCode) return null;
  const park = await parksRepo.findOne({ where: { parkCode } });
  if (!park) return null;
  const next: Partial<ParkThingToDo> = {
    parkId: park.id,
    npsId: item.id,
    title: item.title,
    shortDescription: item.shortDescription ?? null,
    longDescription: item.longDescription ?? null,
    duration: item.duration ?? null,
    activities: item.activities ?? null,
    seasonDescription: item.seasonDescription ?? null,
    accessibility: item.accessibility ?? null,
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

@Processor(SYNC_NPS_THINGS_TO_DO_QUEUE)
export class SyncNpsThingsToDoProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsThingsToDoProcessor.name);

  constructor(
    @InjectRepository(ParkThingToDo)
    private readonly thingsToDo: Repository<ParkThingToDo>,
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
      const res = await this.nps.listThingsToDo({ start, limit });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.thingsToDo.exists({
          where: { npsId: item.id },
        });
        const result = await upsertNpsThingToDo(
          this.thingsToDo,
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
      const r = await this.thingsToDo
        .createQueryBuilder()
        .update(ParkThingToDo)
        .set({ isActive: false })
        .where('nps_id NOT IN (:...seen) AND is_active = true', {
          seen: Array.from(seen),
        })
        .execute();
      deactivated = r.affected ?? 0;
    }

    this.logger.log(
      `sync_nps_things_to_do complete: added=${added} updated=${updated} deactivated=${deactivated}`,
    );
    return { added, updated, deactivated };
  }
}
