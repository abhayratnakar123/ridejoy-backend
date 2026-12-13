import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Fairground } from './entities/fairground.entity';
import { FairgroundArena } from './entities/fairground-arena.entity';
import { FairgroundEvent } from './entities/fairground-event.entity';
import { FairgroundPhoto } from './entities/fairground-photo.entity';
import { FairgroundsController } from './fairgrounds.controller';
import { FairgroundsService } from './fairgrounds.service';
import { RoutingModule } from '../routing/routing.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Fairground, FairgroundPhoto, FairgroundArena, FairgroundEvent]),
    RoutingModule,
  ],
  controllers: [FairgroundsController],
  providers: [FairgroundsService],
  // The admin console and the OSM import use the same repositories.
  exports: [TypeOrmModule],
})
export class FairgroundsModule {}
