import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { Queue } from 'bullmq';
import { AppModule } from '../src/app.module';
import { SYNC_NPS_PARKS_QUEUE } from '../src/sync/jobs/sync-nps-parks.processor';
import { SYNC_NPS_ALERTS_QUEUE } from '../src/sync/jobs/sync-nps-alerts.processor';
import { SYNC_NPS_CAMPGROUNDS_QUEUE } from '../src/sync/jobs/sync-nps-campgrounds.processor';
import { SYNC_NPS_PLACES_QUEUE } from '../src/sync/jobs/sync-nps-places.processor';
import { SYNC_NPS_THINGS_TO_DO_QUEUE } from '../src/sync/jobs/sync-nps-things-to-do.processor';
import { SYNC_NPS_VISITOR_CENTERS_QUEUE } from '../src/sync/jobs/sync-nps-visitor-centers.processor';
import { SYNC_NPS_WEBCAMS_QUEUE } from '../src/sync/jobs/sync-nps-webcams.processor';
import { SYNC_NPS_BOUNDARIES_QUEUE } from '../src/sync/jobs/sync-nps-boundaries.processor';
import { SYNC_OSM_TRAILS_QUEUE } from '../src/sync/jobs/sync-osm-trails.processor';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const parksQueue = new Queue(SYNC_NPS_PARKS_QUEUE, {
    connection: { url: process.env.REDIS_URL },
  });
  const alertsQueue = new Queue(SYNC_NPS_ALERTS_QUEUE, {
    connection: { url: process.env.REDIS_URL },
  });
  const campgroundsQueue = new Queue(SYNC_NPS_CAMPGROUNDS_QUEUE, {
    connection: { url: process.env.REDIS_URL },
  });
  const placesQueue = new Queue(SYNC_NPS_PLACES_QUEUE, { connection: { url: process.env.REDIS_URL } });
  const thingsQueue = new Queue(SYNC_NPS_THINGS_TO_DO_QUEUE, { connection: { url: process.env.REDIS_URL } });
  const visitorQueue = new Queue(SYNC_NPS_VISITOR_CENTERS_QUEUE, { connection: { url: process.env.REDIS_URL } });
  const webcamsQueue = new Queue(SYNC_NPS_WEBCAMS_QUEUE, { connection: { url: process.env.REDIS_URL } });
  const boundariesQueue = new Queue(SYNC_NPS_BOUNDARIES_QUEUE, { connection: { url: process.env.REDIS_URL } });
  const osmTrailsQueue = new Queue(SYNC_OSM_TRAILS_QUEUE, { connection: { url: process.env.REDIS_URL } });

  const parksJob = await parksQueue.add('full-sync', {});
  await alertsQueue.add('refresh', {});
  await campgroundsQueue.add('full-sync', {});
  await placesQueue.add('full-sync', {});
  await thingsQueue.add('full-sync', {});
  await visitorQueue.add('full-sync', {});
  await webcamsQueue.add('full-sync', {});
  await boundariesQueue.add('full-sync', {});
  await osmTrailsQueue.add('full-sync', {});

  console.log('Enqueued parks + alerts + campgrounds + places + thingsToDo + visitorCenters + webcams + boundaries + osmTrails');
  console.log('Parks job id:', parksJob.id, '— check Nest logs for progress.');

  await app.close();
  await parksQueue.close();
  await alertsQueue.close();
  await campgroundsQueue.close();
  await placesQueue.close();
  await thingsQueue.close();
  await visitorQueue.close();
  await webcamsQueue.close();
  await boundariesQueue.close();
  await osmTrailsQueue.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
