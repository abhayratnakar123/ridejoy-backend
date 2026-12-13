import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkAlert } from '../../parks/entities/park-alert.entity';
import { NpsClient } from '../nps/nps.client';
import { NpsAlertResponseItem } from '../nps/nps.types';

export const SYNC_NPS_ALERTS_QUEUE = 'sync-nps-alerts';

export async function upsertNpsAlert(
  repo: Repository<ParkAlert>,
  parksRepo: Repository<Park>,
  item: NpsAlertResponseItem,
): Promise<ParkAlert | null> {
  const park = await parksRepo.findOne({ where: { parkCode: item.parkCode } });
  if (!park) return null;
  const next: Partial<ParkAlert> = {
    parkId: park.id,
    npsId: item.id,
    title: item.title,
    description: item.description ?? null,
    category: (item.category ?? 'Information') as ParkAlert['category'],
    url: item.url ?? null,
    isActive: true,
    lastIndexedAt: item.lastIndexedDate ? new Date(item.lastIndexedDate) : null,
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

@Processor(SYNC_NPS_ALERTS_QUEUE)
export class SyncNpsAlertsProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsAlertsProcessor.name);

  constructor(
    @InjectRepository(ParkAlert) private readonly alerts: Repository<ParkAlert>,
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
      const res = await this.nps.listAlerts({ start, limit });
      total = res.total;
      for (const item of res.data) {
        const existed = await this.alerts.exists({ where: { npsId: item.id } });
        const result = await upsertNpsAlert(this.alerts, this.parks, item);
        if (result === null) continue;
        seen.add(item.id);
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
      const result = await this.alerts
        .createQueryBuilder()
        .update(ParkAlert)
        .set({ isActive: false })
        // Admin-added alerts (nps_id NULL) are never the feed's to retire.
        .where('nps_id IS NOT NULL AND nps_id NOT IN (:...seen) AND is_active = true', {
          seen: Array.from(seen),
        })
        .execute();
      deactivated = result.affected ?? 0;
    }

    this.logger.log(
      `sync_nps_alerts complete: added=${added} updated=${updated} deactivated=${deactivated}`,
    );
    return { added, updated, deactivated };
  }
}
