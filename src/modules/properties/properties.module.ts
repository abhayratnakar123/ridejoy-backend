import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PropertiesController } from './properties.controller';
import { ListingConfigController } from './listing-config.controller';
import { PropertiesService } from './properties.service';
import { Property } from './entities/property.entity';
import { PropertyMedia } from './entities/property-media.entity';
import { PropertyCalendar } from './entities/property-calendar.entity';
import { PropertyHorseProfile } from './entities/property-horse-profile.entity';
import { CoHost } from '../cohosts/entities/co-host.entity';
import { User } from '../../users/entities/user.entity';
import { Listing } from '../../listings/entities/listing.entity';
import { BusinessHost } from '../business-host/entities/business-host.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { CancellationPolicy } from '../cancellation-policies/entities/cancellation-policy.entity';
import { ReviewsModule } from '../../reviews/reviews.module';

@Module({
  imports: [
    ReviewsModule,
    TypeOrmModule.forFeature([
      Property,
      PropertyMedia,
      PropertyCalendar,
      PropertyHorseProfile,
      CoHost,
      User,
      Listing,
      BusinessHost,
      BusinessProfile,
      // Read by the publish gate. Registered here rather than importing
      // CancellationPoliciesModule, which already imports this module — that
      // direction is the cycle.
      CancellationPolicy,
    ]),
  ],
  controllers: [PropertiesController, ListingConfigController],
  providers: [PropertiesService],
  exports: [PropertiesService],
})
export class PropertiesModule {}
