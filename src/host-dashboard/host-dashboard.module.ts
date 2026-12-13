import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BookingsModule } from '../bookings/bookings.module';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { PropertyMedia } from '../modules/properties/entities/property-media.entity';
import { TravelerFavorite } from '../modules/traveler-favorites/entities/traveler-favorite.entity';
import { Review } from '../reviews/entities/review.entity';
import { Badge } from '../badges/entities/badge.entity';
import { UserBadge } from '../badges/entities/user-badge.entity';
import { User } from '../users/entities/user.entity';
import { HostDashboardService } from './host-dashboard.service';
import { HostDashboardController } from './host-dashboard.controller';
import { AnalyticsModule } from '../analytics/analytics.module';
import { PayoutsModule } from '../modules/payouts/payouts.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [
    BookingsModule,
    AnalyticsModule,
    PayoutsModule,
    SettingsModule,
    TypeOrmModule.forFeature([
      Booking,
      Property,
      PropertyMedia,
      TravelerFavorite,
      Review,
      Badge,
      UserBadge,
      User,
    ]),
  ],
  controllers: [HostDashboardController],
  providers: [HostDashboardService],
})
export class HostDashboardModule {}
