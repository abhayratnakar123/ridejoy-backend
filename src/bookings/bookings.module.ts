import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { Booking } from './entities/booking.entity';
import { BookingGroup } from './entities/booking-group.entity';
import { BookingHorse } from './entities/booking-horse.entity';
import { BookingInstallment } from './entities/booking-installment.entity';
import { PaymentPlansService } from './payment-plans.service';
import { PaymentPlansCron } from './payment-plans.cron';
import { BookingCheckoutService } from './booking-checkout.service';
import { Property } from '../modules/properties/entities/property.entity';
import { PropertyCalendar } from '../modules/properties/entities/property-calendar.entity';
import { PropertyMedia } from '../modules/properties/entities/property-media.entity';
import { Listing } from '../listings/entities/listing.entity';
import { User } from '../users/entities/user.entity';
import { Review } from '../reviews/entities/review.entity';
import { TravelerProfile } from '../modules/traveler-profile/entities/traveler-profile.entity';
import { BusinessProfile } from '../modules/business-profile/entities/business-profile.entity';
import { BookingRefundAdjudication } from './entities/booking-refund-adjudication.entity';
import { CancellationPolicy } from '../modules/cancellation-policies/entities/cancellation-policy.entity';
import { CancellationPoliciesModule } from '../modules/cancellation-policies/cancellation-policies.module';
import { BookingsService } from './bookings.service';
import { RefundSettlementService } from './refund-settlement.service';
import {
  BookingsController,
  HostBookingsController,
} from './bookings.controller';
import { StripeWebhookController } from './stripe-webhook.controller';
import { StripeModule } from '../services/stripe/stripe.module';
import { EmailModule } from '../services/email/email.module';
import { TwilioModule } from '../services/twilio/twilio.module';
import { PushModule } from '../services/push/push.module';
import { MessagingModule } from '../messaging/messaging.module';
import { CoHostsModule } from '../modules/cohosts/cohosts.module';
import { SettingsModule } from '../settings/settings.module';
import { BookingsCronService } from './bookings.cron';
import { BadgesModule } from '../badges/badges.module';
import { PropertiesModule } from '../modules/properties/properties.module';
import { ListingUnpublishService } from './listing-unpublish.service';
import { ListingUnpublishController } from './listing-unpublish.controller';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([
      Booking,
      BookingGroup,
      BookingHorse,
      BookingInstallment,
      Property,
      PropertyCalendar,
      PropertyMedia,
      Listing,
      User,
      Review,
      // The traveler's address for Stripe `shipping` (Affirm) lives here, not
      // on `users`.
      TravelerProfile,
      // Source of the host's `businessId` on a booking response. Note this is
      // `business_profiles`, not `business_hosts` — `properties.business_id`
      // points at the latter and is a different id space.
      BusinessProfile,
      // Read when a booking is created (to snapshot the terms) and written
      // when one is cancelled under a custom policy.
      CancellationPolicy,
      BookingRefundAdjudication,
    ]),
    // Supplies CancellationPoliciesService.loadSources, the single place that
    // knows a listing's frozen policy pointer may be `superseded`.
    CancellationPoliciesModule,
    StripeModule,
    EmailModule,
    TwilioModule,
    PushModule,
    MessagingModule,
    CoHostsModule,
    SettingsModule,
    BadgesModule,
    // Ownership check for host unpublish. No cycle: PropertiesModule does not
    // import this module.
    PropertiesModule,
  ],
  controllers: [
    BookingsController,
    HostBookingsController,
    StripeWebhookController,
    ListingUnpublishController,
  ],
  providers: [
    BookingsService,
    BookingCheckoutService,
    BookingsCronService,
    RefundSettlementService,
    ListingUnpublishService,
    PaymentPlansService,
    PaymentPlansCron,
  ],
  // RefundSettlementService is exported for the two admin refund paths, which
  // must both go through it. AdminModule already imports this module.
  exports: [BookingsService, RefundSettlementService, PaymentPlansService],
})
export class BookingsModule {}
