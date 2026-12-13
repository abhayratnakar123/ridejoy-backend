import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { ScheduleModule } from '@nestjs/schedule';
import { EnvModule } from './config/env.module';
import { DbModule } from './db/db.module';
import { AvailabilityModule } from './availability/availability.module';
import { SyncModule } from './sync/sync.module'; // requires Redis
import { ParksModule } from './parks/parks.module';
import { FairgroundsModule } from './fairgrounds/fairgrounds.module';
import { UsersModule } from './users/users.module';
import { AdminModule } from './admin/admin.module'; // requires Redis
import { ListingsModule } from './listings/listings.module';
import { BookingsModule } from './bookings/bookings.module';
import { VerificationsModule } from './verifications/verifications.module';
import { ReportsModule } from './reports/reports.module';
import { ReviewsModule } from './reviews/reviews.module';
import { MemoriesModule } from './memories/memories.module';
import { JournalModule } from './journal/journal.module';
import { ReelsModule } from './reels/reels.module';
import { HostDashboardModule } from './host-dashboard/host-dashboard.module';
import { BadgesModule } from './badges/badges.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ReferralsModule } from './referrals/referrals.module';
import { MessagingModule } from './messaging/messaging.module';

// ridejoy-v1 modules
import { AuthModule } from './modules/auth/auth.module';
import { S3Module } from './services/s3/s3.module';
import { CheckrModule } from './services/checkr/checkr.module';
import { CloudinaryModule } from './services/cloudinary/cloudinary.module';
import { HostProfileModule } from './modules/host-profile/host-profile.module';
import { TravelerProfileModule } from './modules/traveler-profile/traveler-profile.module';
import { BusinessHostModule } from './modules/business-host/business-host.module';
import { BusinessProfileModule } from './modules/business-profile/business-profile.module';
import { FormsModule } from './modules/forms/forms.module';
import { PropertiesModule } from './modules/properties/properties.module';
import { HostCollectionsModule } from './modules/host-collections/host-collections.module';
import { QuickBuildModule } from './modules/quick-build/quick-build.module';
import { CancellationPoliciesModule } from './modules/cancellation-policies/cancellation-policies.module';
import { CoHostsModule } from './modules/cohosts/cohosts.module';
import { ContactModule } from './contact/contact.module';
import { EarlyAccessModule } from './early-access/early-access.module';
import { DeferredLinksModule } from './deferred-links/deferred-links.module';
import { CalendarSyncModule } from './modules/calendar-sync/calendar-sync.module';
import { InsuranceModule } from './insurance/insurance.module';
import { TravelerListingsModule } from './modules/traveler-listings/traveler-listings.module';
import { SmartSearchModule } from './modules/smart-search/smart-search.module';
import { SafetyModule } from './modules/safety/safety.module';
import { TravelerBusinessesModule } from './modules/traveler-businesses/traveler-businesses.module';
import { StripeModule } from './services/stripe/stripe.module';
import { PushModule } from './services/push/push.module';
import { NotificationsModule } from './notifications/notifications.module';
import { TravelerFavoritesModule } from './modules/traveler-favorites/traveler-favorites.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { SettingsModule } from './settings/settings.module';
import { AppVersionModule } from './app-version/app-version.module';

import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    // Core
    EnvModule,
    DbModule,
    // Global — capacity accounting shared by bookings and traveler-listings.
    AvailabilityModule,
    // Cron scheduler — registered here at the root so booking cleanup crons
    // run independently of SyncModule (which is Redis-bound and may fail to load).
    ScheduleModule.forRoot(),
    // Parks / NPS data (TypeORM)
    SyncModule,
    ParksModule,
    FairgroundsModule,
    AdminModule,
    // User-facing (TypeORM)
    UsersModule,
    ListingsModule,
    BookingsModule,
    VerificationsModule,
    ReportsModule,
    ReviewsModule,
    MemoriesModule,
    JournalModule,
    ReelsModule,
    HostDashboardModule,
    BadgesModule,
    AnalyticsModule,
    ReferralsModule,
    MessagingModule,
    // ridejoy-v1 — auth, hosts, properties (TypeORM)
    S3Module,
    CloudinaryModule,
    CheckrModule,
    AuthModule,
    HostProfileModule,
    TravelerProfileModule,
    BusinessHostModule,
    BusinessProfileModule,
    FormsModule,
    PropertiesModule,
    HostCollectionsModule,
    QuickBuildModule,
    CancellationPoliciesModule,
    CoHostsModule,
    ContactModule,
    EarlyAccessModule,
    DeferredLinksModule,
    CalendarSyncModule,
    InsuranceModule,
    TravelerListingsModule,
    SmartSearchModule,
    SafetyModule,
    TravelerBusinessesModule,
    TravelerFavoritesModule,
    StripeModule,
    PushModule,
    NotificationsModule,
    PayoutsModule,
    SettingsModule,
    AppVersionModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Global rate limit (budget from ThrottlerModule in AuthModule); sensitive
    // routes tighten it with @Throttle, webhooks opt out with @SkipThrottle.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
  ],
})
export class AppModule {}
