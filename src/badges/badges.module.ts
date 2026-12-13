import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Badge } from './entities/badge.entity';
import { UserBadge } from './entities/user-badge.entity';
import { Review } from '../reviews/entities/review.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { PushModule } from '../services/push/push.module';
import { BadgesService } from './badges.service';
import { BadgesController } from './badges.controller';

@Module({
  // Read-only repos for the evaluator. Registering these entities here just
  // gives this module its own repository providers — it does NOT import the
  // Reviews/Bookings modules, so there's no circular dependency when those
  // modules import BadgesModule to fire evaluation.
  imports: [
    TypeOrmModule.forFeature([
      Badge,
      UserBadge,
      Review,
      Booking,
      Property,
      User,
    ]),
    PushModule,
  ],
  controllers: [BadgesController],
  providers: [BadgesService],
  exports: [TypeOrmModule, BadgesService],
})
export class BadgesModule {}
