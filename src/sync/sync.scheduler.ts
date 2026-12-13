import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { SYNC_NPS_PARKS_QUEUE } from './jobs/sync-nps-parks.processor';
import { SYNC_NPS_ALERTS_QUEUE } from './jobs/sync-nps-alerts.processor';
import { SYNC_NPS_CAMPGROUNDS_QUEUE } from './jobs/sync-nps-campgrounds.processor';
import { SYNC_NPS_PLACES_QUEUE } from './jobs/sync-nps-places.processor';
import { SYNC_NPS_THINGS_TO_DO_QUEUE } from './jobs/sync-nps-things-to-do.processor';
import { SYNC_NPS_VISITOR_CENTERS_QUEUE } from './jobs/sync-nps-visitor-centers.processor';
import { SYNC_NPS_WEBCAMS_QUEUE } from './jobs/sync-nps-webcams.processor';
import { SYNC_NPS_BOUNDARIES_QUEUE } from './jobs/sync-nps-boundaries.processor';
import { SYNC_OSM_TRAILS_QUEUE } from './jobs/sync-osm-trails.processor';
import { SYNC_OSM_FAIRGROUNDS_QUEUE } from './jobs/sync-osm-fairgrounds.processor';

@Injectable()
export class SyncScheduler {
  private readonly logger = new Logger(SyncScheduler.name);

  constructor(
    @InjectQueue(SYNC_NPS_PARKS_QUEUE) private readonly parksQueue: Queue,
    @InjectQueue(SYNC_NPS_ALERTS_QUEUE) private readonly alertsQueue: Queue,
    @InjectQueue(SYNC_NPS_CAMPGROUNDS_QUEUE)
    private readonly campgroundsQueue: Queue,
    @InjectQueue(SYNC_NPS_PLACES_QUEUE) private readonly placesQueue: Queue,
    @InjectQueue(SYNC_NPS_THINGS_TO_DO_QUEUE)
    private readonly thingsToDoQueue: Queue,
    @InjectQueue(SYNC_NPS_VISITOR_CENTERS_QUEUE)
    private readonly visitorCentersQueue: Queue,
    @InjectQueue(SYNC_NPS_WEBCAMS_QUEUE) private readonly webcamsQueue: Queue,
    @InjectQueue(SYNC_NPS_BOUNDARIES_QUEUE)
    private readonly boundariesQueue: Queue,
    @InjectQueue(SYNC_OSM_TRAILS_QUEUE) private readonly osmTrailsQueue: Queue,
    @InjectQueue(SYNC_OSM_FAIRGROUNDS_QUEUE) private readonly osmFairgroundsQueue: Queue,
  ) {}

  // 15th of the month, 06:00 UTC — new fairgrounds appear on OSM slowly, and
  // every state is one Overpass query.
  // Switched off for now, like the admin "Import from OpenStreetMap" button.
  // Restore the decorator below to turn the monthly import back on.
  // @Cron('0 6 15 * *', { timeZone: 'UTC' })
  async monthlyOsmFairgroundsImport(): Promise<void> {
    this.logger.log('Enqueuing sync_osm_fairgrounds');
    await this.osmFairgroundsQueue.add('monthly', {}, { removeOnComplete: 20, removeOnFail: 50 });
  }

  // Nightly 02:00 UTC
  @Cron('0 2 * * *', { timeZone: 'UTC' })
  async nightlyParksSync(): Promise<void> {
    this.logger.log('Enqueuing nightly sync_nps_parks');
    await this.parksQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Every 2 hours
  @Cron('0 */2 * * *', { timeZone: 'UTC' })
  async alertsSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_alerts');
    await this.alertsQueue.add(
      'refresh',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Nightly 02:15 UTC
  @Cron('15 2 * * *', { timeZone: 'UTC' })
  async nightlyCampgroundsSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_campgrounds');
    await this.campgroundsQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Nightly 02:30 UTC
  @Cron('30 2 * * *', { timeZone: 'UTC' })
  async nightlyPlacesSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_places');
    await this.placesQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Nightly 02:45 UTC
  @Cron('45 2 * * *', { timeZone: 'UTC' })
  async nightlyThingsToDoSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_things_to_do');
    await this.thingsToDoQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Nightly 03:00 UTC
  @Cron('0 3 * * *', { timeZone: 'UTC' })
  async nightlyVisitorCentersSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_visitor_centers');
    await this.visitorCentersQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Nightly 03:15 UTC
  @Cron('15 3 * * *', { timeZone: 'UTC' })
  async nightlyWebcamsSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_webcams');
    await this.webcamsQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // First day of month, 04:00 UTC — boundaries rarely change
  @Cron('0 4 1 * *', { timeZone: 'UTC' })
  async monthlyBoundariesSync(): Promise<void> {
    this.logger.log('Enqueuing sync_nps_boundaries');
    await this.boundariesQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }

  // Sundays 05:00 UTC — heavy job, run once a week
  @Cron('0 5 * * 0', { timeZone: 'UTC' })
  async weeklyOsmTrailsSync(): Promise<void> {
    this.logger.log('Enqueuing sync_osm_trails');
    await this.osmTrailsQueue.add(
      'full-sync',
      {},
      { removeOnComplete: 50, removeOnFail: 100 },
    );
  }
}
