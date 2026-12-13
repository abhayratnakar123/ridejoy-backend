import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkTrail } from '../../parks/entities/park-trail.entity';
import { OverpassClient } from '../osm/overpass.client';
import {
  polygonMbrs,
  parseTrailTags,
  wayToLineString,
} from '../osm/osm-helpers';

export const SYNC_OSM_TRAILS_QUEUE = 'sync-osm-trails';

@Processor(SYNC_OSM_TRAILS_QUEUE)
export class SyncOsmTrailsProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncOsmTrailsProcessor.name);
  private readonly overpass = new OverpassClient();

  constructor(
    @InjectRepository(Park) private readonly parks: Repository<Park>,
    @InjectRepository(ParkTrail) private readonly trails: Repository<ParkTrail>,
    @InjectDataSource() private readonly ds: DataSource,
  ) {
    super();
  }

  async process(_job: Job): Promise<{
    parksProcessed: number;
    trailsAdded: number;
    trailsUpdated: number;
  }> {
    const parksWithBoundary = await this.parks
      .createQueryBuilder('p')
      .where('p.boundary IS NOT NULL')
      .andWhere('p.is_active = true')
      // Locked parks keep the trails an admin curated.
      .andWhere('p.manually_managed = false')
      .getMany();

    // Cap bbox span at 2° in either dimension. Multi-parcel parks (e.g.
    // Emmett Till spans MS↔IL, Blue Ridge Parkway VA↔NC, Gulf Islands FL↔MS)
    // produce union-MBRs that pull tens of thousands of unrelated OSM trails.
    // Per-polygon iteration would be the correct fix; for now we skip + warn.
    const MAX_BBOX_SPAN_DEG = 2.0;

    let trailsAdded = 0;
    let trailsUpdated = 0;
    let parksSkippedWideBbox = 0;
    let trailsSkippedNonIntersecting = 0;
    for (const park of parksWithBoundary) {
      const mbrs = polygonMbrs(
        park.boundary as { coordinates: number[][][][] } | null,
      );
      if (mbrs.length === 0) continue;
      const seenOsmIds: string[] = [];
      let parkProcessedAtLeastOnePolygon = false;
      let parkSkippedAllPolygons = true;
      for (const [s, w, n, e] of mbrs) {
        if (e - w > MAX_BBOX_SPAN_DEG || n - s > MAX_BBOX_SPAN_DEG) {
          this.logger.warn(
            `${park.parkCode}: skipping polygon with bbox ${(e - w).toFixed(2)}°×${(n - s).toFixed(2)}°`,
          );
          continue;
        }
        parkSkippedAllPolygons = false;
        let ways;
        try {
          ways = await this.overpass.fetchTrailsInBbox(s, w, n, e);
        } catch (err) {
          this.logger.warn(
            `Overpass failed for ${park.parkCode}: ${(err as Error).message}`,
          );
          continue;
        }
        parkProcessedAtLeastOnePolygon = true;
        for (const way of ways) {
          const line = wayToLineString(way);
          if (!line) continue;
          const tags = parseTrailTags(way);
          const osmId = `way/${way.id}`;
          // Skip if we've already processed this osm_id for this park (multi-polygon parks
          // can have polygons whose Overpass bboxes overlap and return the same way twice)
          if (seenOsmIds.includes(osmId)) continue;

          // Defensive ST_Intersects: bbox is necessarily wider than the actual
          // polygon, so Overpass returns trails outside the park (e.g. roads in
          // adjacent towns). Discard any trail that doesn't actually touch the
          // park's boundary geometry.
          const intersects = await this.ds.query<{ intersects: boolean }[]>(
            `SELECT ST_Intersects(
               (SELECT boundary FROM parks WHERE id = $1),
               ST_GeomFromGeoJSON($2)::geography
             ) AS intersects`,
            [park.id, JSON.stringify(line)],
          );
          if (!intersects[0]?.intersects) {
            trailsSkippedNonIntersecting++;
            continue;
          }
          seenOsmIds.push(osmId);

          // Use raw SQL to set geography(LineString) from GeoJSON via ST_GeomFromGeoJSON
          const existing = await this.trails.findOne({ where: { osmId } });
          if (existing) {
            await this.ds.query(
              `UPDATE park_trails
               SET park_id = $10, geometry = ST_GeomFromGeoJSON($1)::geography,
                   length_meters = ST_Length(ST_GeomFromGeoJSON($1)::geography)::int,
                   name = $2, surface = $3, difficulty = $4,
                   horse_friendly = $5, bicycle_allowed = $6, foot_allowed = $7,
                   osm_raw = $8::jsonb, is_active = true, updated_at = now()
               WHERE id = $9`,
              [
                JSON.stringify(line),
                tags.name,
                tags.surface,
                tags.difficulty,
                tags.horseFriendly,
                tags.bicycleAllowed,
                tags.footAllowed,
                JSON.stringify(way),
                existing.id,
                park.id,
              ],
            );
            trailsUpdated++;
          } else {
            await this.ds.query(
              `INSERT INTO park_trails
               (id, park_id, osm_id, name, geometry, length_meters, surface, difficulty,
                horse_friendly, bicycle_allowed, foot_allowed, is_active, osm_raw)
               VALUES (gen_random_uuid(), $1, $2, $3,
                       ST_GeomFromGeoJSON($4)::geography,
                       ST_Length(ST_GeomFromGeoJSON($4)::geography)::int,
                       $5, $6, $7, $8, $9, true, $10::jsonb)`,
              [
                park.id,
                osmId,
                tags.name,
                JSON.stringify(line),
                tags.surface,
                tags.difficulty,
                tags.horseFriendly,
                tags.bicycleAllowed,
                tags.footAllowed,
                JSON.stringify(way),
              ],
            );
            trailsAdded++;
          }
        }
      }
      if (parkSkippedAllPolygons) {
        this.logger.warn(
          `${park.parkCode}: all polygons exceeded 2°; no trails imported`,
        );
        parksSkippedWideBbox++;
      }

      // Soft-delete trails for this park whose osm_id wasn't seen this run
      if (seenOsmIds.length > 0 && parkProcessedAtLeastOnePolygon) {
        await this.trails
          .createQueryBuilder()
          .update(ParkTrail)
          .set({ isActive: false })
          .where(
            'park_id = :parkId AND osm_id NOT IN (:...seen) AND is_active = true',
            {
              parkId: park.id,
              seen: seenOsmIds,
            },
          )
          .execute();
      }
    }

    this.logger.log(
      `sync_osm_trails complete: parksProcessed=${parksWithBoundary.length} trailsAdded=${trailsAdded} trailsUpdated=${trailsUpdated} parksSkippedWideBbox=${parksSkippedWideBbox} trailsSkippedNonIntersecting=${trailsSkippedNonIntersecting}`,
    );
    return {
      parksProcessed: parksWithBoundary.length,
      trailsAdded,
      trailsUpdated,
    };
  }
}
