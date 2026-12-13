import { Report } from '../reports/entities/report.entity';
import { SafetyModule } from '../modules/safety/safety.module';
import { PushModule } from '../services/push/push.module';
import { EmailModule } from '../services/email/email.module';
import { ReviewsRevealCron } from './reviews-reveal.cron';
import { ReviewRequestsCron } from './review-requests.cron';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Review } from './entities/review.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { ReviewsService } from './reviews.service';
import {
  HostReviewsController,
  PropertyReviewsController,
  TravelerReviewsController,
  UserReviewsController,
} from './reviews.controller';
import { BadgesModule } from '../badges/badges.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Review, Booking, Property, User, Report]),
    BadgesModule,
    SafetyModule,
    PushModule,
    EmailModule,
  ],
  controllers: [
    PropertyReviewsController,
    UserReviewsController,
    HostReviewsController,
    TravelerReviewsController,
  ],
  providers: [ReviewsService, ReviewRequestsCron, ReviewsRevealCron],
  exports: [TypeOrmModule, ReviewsService],
})
export class ReviewsModule {}
