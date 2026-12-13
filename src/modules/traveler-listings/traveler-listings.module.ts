import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CancellationPolicy } from '../cancellation-policies/entities/cancellation-policy.entity';
import { CancellationPoliciesModule } from '../cancellation-policies/cancellation-policies.module';
import { Property } from '../properties/entities/property.entity';
import { PropertyCalendar } from '../properties/entities/property-calendar.entity';
import { Listing } from '../../listings/entities/listing.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { TravelerFavorite } from '../traveler-favorites/entities/traveler-favorite.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { TravelerListingsService } from './traveler-listings.service';
import { TravelerListingsController } from './traveler-listings.controller';
import { AnalyticsModule } from '../../analytics/analytics.module';
import { ReviewsModule } from '../../reviews/reviews.module';
import { RoutingModule } from '../../routing/routing.module';
import { SafetyModule } from '../safety/safety.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Property,
      PropertyCalendar,
      Listing,
      Booking,
      TravelerFavorite,
      BusinessProfile,
      CancellationPolicy,
    ]),
    AnalyticsModule,
    ReviewsModule,
    RoutingModule,
    SafetyModule,
    // `loadSources` is the single place that knows a listing's frozen policy
    // pointer may be `superseded` and that a host default sits behind it.
    // Resolving the traveler-facing terms by hand here is how the typed
    // `cancellation_preset` column got missed.
    CancellationPoliciesModule,
  ],
  controllers: [TravelerListingsController],
  providers: [TravelerListingsService],
  exports: [TravelerListingsService],
})
export class TravelerListingsModule {}
