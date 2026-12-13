import { Module } from '@nestjs/common';
import { OsrmClient } from '../sync/osm/osrm.client';
import { RoutePlannerService } from './route-planner.service';

@Module({
  // One OsrmClient for the whole app, so its one-request-per-second throttle
  // actually spans every route search instead of resetting per request.
  providers: [
    { provide: OsrmClient, useValue: new OsrmClient() },
    RoutePlannerService,
  ],
  exports: [RoutePlannerService],
})
export class RoutingModule {}
