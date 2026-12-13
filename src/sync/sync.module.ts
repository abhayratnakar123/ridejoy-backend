import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ParksModule } from '../parks/parks.module';
import { NpsClient } from './nps/nps.client';
import {
  SYNC_NPS_PARKS_QUEUE,
  SyncNpsParksProcessor,
} from './jobs/sync-nps-parks.processor';
import {
  SYNC_NPS_ALERTS_QUEUE,
  SyncNpsAlertsProcessor,
} from './jobs/sync-nps-alerts.processor';
import {
  SYNC_NPS_CAMPGROUNDS_QUEUE,
  SyncNpsCampgroundsProcessor,
} from './jobs/sync-nps-campgrounds.processor';
import {
  SYNC_NPS_PLACES_QUEUE,
  SyncNpsPlacesProcessor,
} from './jobs/sync-nps-places.processor';
import {
  SYNC_NPS_THINGS_TO_DO_QUEUE,
  SyncNpsThingsToDoProcessor,
} from './jobs/sync-nps-things-to-do.processor';
import {
  SYNC_NPS_VISITOR_CENTERS_QUEUE,
  SyncNpsVisitorCentersProcessor,
} from './jobs/sync-nps-visitor-centers.processor';
import {
  SYNC_NPS_WEBCAMS_QUEUE,
  SyncNpsWebcamsProcessor,
} from './jobs/sync-nps-webcams.processor';
import {
  SYNC_NPS_BOUNDARIES_QUEUE,
  SyncNpsBoundariesProcessor,
} from './jobs/sync-nps-boundaries.processor';
import {
  SYNC_OSM_TRAILS_QUEUE,
  SyncOsmTrailsProcessor,
} from './jobs/sync-osm-trails.processor';
import {
  SYNC_OSM_FAIRGROUNDS_QUEUE,
  SyncOsmFairgroundsProcessor,
} from './jobs/sync-osm-fairgrounds.processor';
import { FairgroundsModule } from '../fairgrounds/fairgrounds.module';
import { SyncScheduler } from './sync.scheduler';

@Module({
  imports: [
    // ScheduleModule.forRoot() is registered once in AppModule (it's global),
    // so cron scheduling works here without re-registering it.
    BullModule.forRootAsync({
      inject: [ConfigService],
      // BullMQ hands `connection` to ioredis as an options object, which
      // ignores a `url` key and silently falls back to localhost:6379. Parse
      // REDIS_URL into host/port/credentials ourselves.
      useFactory: (config: ConfigService) => {
        const raw = config.get<string>('REDIS_URL');
        if (!raw) return { connection: {} };
        const u = new URL(raw);
        return {
          connection: {
            host: u.hostname,
            port: u.port ? Number(u.port) : 6379,
            username: u.username ? decodeURIComponent(u.username) : undefined,
            password: u.password ? decodeURIComponent(u.password) : undefined,
            db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : undefined,
            ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
          },
        };
      },
    }),
    BullModule.registerQueue(
      { name: SYNC_NPS_PARKS_QUEUE },
      { name: SYNC_NPS_ALERTS_QUEUE },
      { name: SYNC_NPS_CAMPGROUNDS_QUEUE },
      { name: SYNC_NPS_PLACES_QUEUE },
      { name: SYNC_NPS_THINGS_TO_DO_QUEUE },
      { name: SYNC_NPS_VISITOR_CENTERS_QUEUE },
      { name: SYNC_NPS_WEBCAMS_QUEUE },
      { name: SYNC_NPS_BOUNDARIES_QUEUE },
      { name: SYNC_OSM_TRAILS_QUEUE },
      { name: SYNC_OSM_FAIRGROUNDS_QUEUE },
    ),
    ParksModule,
    FairgroundsModule,
    ConfigModule,
  ],
  providers: [
    SyncNpsParksProcessor,
    SyncNpsAlertsProcessor,
    SyncNpsCampgroundsProcessor,
    SyncNpsPlacesProcessor,
    SyncNpsThingsToDoProcessor,
    SyncNpsVisitorCentersProcessor,
    SyncNpsWebcamsProcessor,
    SyncNpsBoundariesProcessor,
    SyncOsmTrailsProcessor,
    SyncOsmFairgroundsProcessor,
    SyncScheduler,
    {
      provide: NpsClient,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new NpsClient(
          config.getOrThrow<string>('NPS_API_BASE_URL'),
          config.getOrThrow<string>('NPS_API_KEY'),
        ),
    },
  ],
  exports: [BullModule, NpsClient],
})
export class SyncModule {}
