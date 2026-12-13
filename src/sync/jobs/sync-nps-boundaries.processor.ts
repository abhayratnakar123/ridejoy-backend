import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { isSyncFrozen } from './sync-nps-parks.processor';
import {
  NpsBoundaryClient,
  NpsBoundaryFeature,
} from '../nps/nps-boundary.client';
import type { GeoJsonMultiPolygon } from '../../db/transformers/multi-polygon.transformer';

export const SYNC_NPS_BOUNDARIES_QUEUE = 'sync-nps-boundaries';

export function normalizeBoundary(
  geometry: unknown,
): GeoJsonMultiPolygon | null {
  if (!geometry || typeof geometry !== 'object') return null;
  const g = geometry as { type: string; coordinates: unknown };
  if (g.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: g.coordinates as number[][][][],
    };
  }
  if (g.type === 'Polygon') {
    return {
      type: 'MultiPolygon',
      coordinates: [g.coordinates as number[][][]],
    };
  }
  return null;
}

export async function applyBoundary(
  parksRepo: Repository<Park>,
  feature: NpsBoundaryFeature,
): Promise<boolean> {
  const code = feature.properties?.UNIT_CODE?.toLowerCase();
  if (!code) return false;
  const park = await parksRepo.findOne({ where: { parkCode: code } });
  // A locked park's boundary may be an admin's IRMA overlay: leave it.
  if (!park || isSyncFrozen(park)) return false;
  const boundary = normalizeBoundary(feature.geometry);
  if (!boundary) return false;
  await parksRepo.update({ id: park.id }, { boundary } as Parameters<
    typeof parksRepo.update
  >[1]);
  return true;
}

@Processor(SYNC_NPS_BOUNDARIES_QUEUE)
export class SyncNpsBoundariesProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncNpsBoundariesProcessor.name);
  private readonly boundaryClient = new NpsBoundaryClient();

  constructor(
    @InjectRepository(Park) private readonly parks: Repository<Park>,
  ) {
    super();
  }

  async process(_job: Job): Promise<{ updated: number; skipped: number }> {
    let updated = 0;
    let skipped = 0;
    for await (const feature of this.boundaryClient.iterateAll(200)) {
      const ok = await applyBoundary(this.parks, feature);
      ok ? updated++ : skipped++;
    }
    this.logger.log(
      `sync_nps_boundaries complete: updated=${updated} skipped=${skipped}`,
    );
    return { updated, skipped };
  }
}
