import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Park } from './entities/park.entity';
import { ParkPhoto } from './entities/park-photo.entity';
import { ParkAlert } from './entities/park-alert.entity';
import { ParkCampground } from './entities/park-campground.entity';
import { ParkPlace } from './entities/park-place.entity';
import { ParkVisitorCenter } from './entities/park-visitor-center.entity';
import { ParkThingToDo } from './entities/park-thing-to-do.entity';
import { ParkWebcam } from './entities/park-webcam.entity';
import { ParkTrail } from './entities/park-trail.entity';
import { ParkWaterFeature } from './entities/park-water-feature.entity';
import { ParksController } from './parks.controller';
import { ParksService } from './parks.service';
import { RoutingModule } from '../routing/routing.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Park,
      ParkPhoto,
      ParkAlert,
      ParkCampground,
      ParkPlace,
      ParkWaterFeature,
      ParkVisitorCenter,
      ParkThingToDo,
      ParkWebcam,
      ParkTrail,
    ]),
    RoutingModule,
  ],
  controllers: [ParksController],
  providers: [ParksService],
  exports: [TypeOrmModule],
})
export class ParksModule {}
