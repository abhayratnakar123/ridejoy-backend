import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Property } from '../properties/entities/property.entity';
import { User } from '../../users/entities/user.entity';
import { Fairground } from '../../fairgrounds/entities/fairground.entity';
import { RoutingModule } from '../../routing/routing.module';
import { AnalyticsModule } from '../../analytics/analytics.module';
import { SmartSearchController } from './smart-search.controller';
import { SmartSearchService } from './smart-search.service';
import { ListingTraitsService } from './listing-traits.service';
import { SavedTripsController } from './saved-trips.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Property, Fairground, User]),
    RoutingModule,
    AnalyticsModule,
  ],
  controllers: [SmartSearchController, SavedTripsController],
  providers: [SmartSearchService, ListingTraitsService],
})
export class SmartSearchModule {}
