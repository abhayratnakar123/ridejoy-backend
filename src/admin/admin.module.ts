import { HostCollectionsModule } from '../modules/host-collections/host-collections.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/entities/role.entity';
import { UserRole } from '../users/entities/user-role.entity';
import { Referral } from '../users/entities/referral.entity';
import { ReferralPartner } from '../referrals/entities/referral-partner.entity';
import { ReferralCodeModule } from '../referrals/referral-code.module';
import { AdminAuditLog } from './audit/audit-log.entity';
import { AdminSession } from './sessions/admin-session.entity';
import { AuditLogService } from './audit/audit-log.service';
import { AdminAuthController } from './auth/admin-auth.controller';
import { AdminAuthService } from './auth/admin-auth.service';
import { AdminJwtStrategy } from './auth/admin-jwt.strategy';
import { AdminSeedService } from './auth/admin-seed.service';
import { AdminDashboardController } from './dashboard/admin-dashboard.controller';
import { AttentionService } from './dashboard/attention.service';
import { FeedService } from './dashboard/feed.service';
import { NowService } from './dashboard/now.service';
import { HealthService } from './dashboard/health.service';
import { TrendService } from './dashboard/trend.service';
import { AdminListingsController } from './queues/admin-listings.controller';
import { AdminListingsService } from './queues/admin-listings.service';
import { AdminIdVerificationsController } from './queues/admin-id-verifications.controller';
import { AdminIdVerificationsService } from './queues/admin-id-verifications.service';
import { AdminCheckrController } from './queues/admin-checkr.controller';
import { AdminCheckrService } from './queues/admin-checkr.service';
import { AdminReportsController } from './queues/admin-reports.controller';
import { AdminReportsService } from './queues/admin-reports.service';
import { Listing } from '../listings/entities/listing.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { IdVerification } from '../verifications/entities/id-verification.entity';
import { Report } from '../reports/entities/report.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Review } from '../reviews/entities/review.entity';
import { Badge } from '../badges/entities/badge.entity';
import { UserBadge } from '../badges/entities/user-badge.entity';
import { SyncModule } from '../sync/sync.module';
import { ParksModule } from '../parks/parks.module';
import { CloudinaryModule } from '../services/cloudinary/cloudinary.module';
import { StripeModule } from '../services/stripe/stripe.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { BadgesModule } from '../badges/badges.module';
import { AdminParksController } from './parks/admin-parks.controller';
import { AdminParksService } from './parks/admin-parks.service';
import { AdminParkChildrenController } from './parks/admin-park-children.controller';
import { AdminParkChildrenService } from './parks/admin-park-children.service';
import { AdminFairgroundsController } from './fairgrounds/admin-fairgrounds.controller';
import { AdminFairgroundsService } from './fairgrounds/admin-fairgrounds.service';
import { FairgroundImportService } from './fairgrounds/fairground-import.service';
import { FairgroundBulkEditService } from './fairgrounds/fairground-bulk-edit.service';
import { ParkImportService } from './parks/park-import.service';
import { ParkBulkEditService } from './parks/park-bulk-edit.service';
import { FairgroundsModule } from '../fairgrounds/fairgrounds.module';
import { AdminUsersController } from './users/admin-users.controller';
import { AdminUsersService } from './users/admin-users.service';
import { AdminBookingsController } from './bookings/admin-bookings.controller';
import { AdminBookingsService } from './bookings/admin-bookings.service';
import { AdminConversationsController } from './conversations/admin-conversations.controller';
import { AdminConversationsService } from './conversations/admin-conversations.service';
import { AdminInsightsController } from './insights/admin-insights.controller';
import { AdminInsightsService } from './insights/admin-insights.service';
import { AdminTravelerActivityService } from './insights/admin-traveler-activity.service';
import { AdminAuditLogController } from './audit/admin-audit-log.controller';
import { AdminReviewsController } from './reviews/admin-reviews.controller';
import { AdminReviewsService } from './reviews/admin-reviews.service';
import { AdminBadgesController } from './badges/admin-badges.controller';
import { AdminBadgesService } from './badges/admin-badges.service';
import { AdminContactController } from './contact/admin-contact.controller';
import { AdminContactService } from './contact/admin-contact.service';
import { ContactQuery } from '../contact/entities/contact-query.entity';
import { ContactQueryEvent } from '../contact/entities/contact-query-event.entity';
import { PushModule } from '../services/push/push.module';
import { AdminEarlyAccessController } from './early-access/admin-early-access.controller';
import { AdminEarlyAccessService } from './early-access/admin-early-access.service';
import { EarlyAccessSignup } from '../early-access/entities/early-access-signup.entity';
import { AdminSettingsController } from './settings/admin-settings.controller';
import { AdminAppVersionController } from './settings/admin-app-version.controller';
import { AppVersionModule } from '../app-version/app-version.module';
import { SettingsModule } from '../settings/settings.module';
import { AdminInsuranceController } from './queues/admin-insurance.controller';
import { AdminInsuranceService } from './queues/admin-insurance.service';
import { AdminCancellationPoliciesController } from './queues/admin-cancellation-policies.controller';
import { AdminPolicyAuthoringController } from './queues/admin-policy-authoring.controller';
import { AdminCancellationPoliciesService } from './queues/admin-cancellation-policies.service';
import { AdminRefundAdjudicationsController } from './queues/admin-refund-adjudications.controller';
import { AdminRefundAdjudicationsService } from './queues/admin-refund-adjudications.service';
import { CancellationPolicy } from '../modules/cancellation-policies/entities/cancellation-policy.entity';
import { BookingRefundAdjudication } from '../bookings/entities/booking-refund-adjudication.entity';
import { BookingsModule } from '../bookings/bookings.module';
import { BusinessProfile } from '../modules/business-profile/entities/business-profile.entity';
import { AdminReferralsController } from './referrals/admin-referrals.controller';
import { AdminReferralsService } from './referrals/admin-referrals.service';
import { MessagingModule } from '../messaging/messaging.module';
import { Conversation } from '../messaging/entities/conversation.entity';
import { Message } from '../messaging/entities/message.entity';
import { StayMemory } from '../memories/entities/stay-memory.entity';
import { BusinessHost } from '../modules/business-host/entities/business-host.entity';
import { PasswordResetToken } from '../modules/auth/entities/password-reset-token.entity';
import { PropertiesModule } from '../modules/properties/properties.module';
import { CancellationPoliciesModule } from '../modules/cancellation-policies/cancellation-policies.module';
import { EmailModule } from '../services/email/email.module';
import { AdminHostsController } from './hosts/admin-hosts.controller';
import { AdminHostsService } from './hosts/admin-hosts.service';
import { AdminHostPhoneService } from './hosts/admin-host-phone.service';
import { OtpCode } from '../modules/auth/entities/otp-code.entity';
import { TwilioModule } from '../services/twilio/twilio.module';
import { AdminPropertiesController } from './hosts/admin-properties.controller';
import { AdminPropertiesService } from './hosts/admin-properties.service';
import { FormsModule } from '../modules/forms/forms.module';
import { AdminQuestionnaireController } from './hosts/admin-questionnaire.controller';
import { AdminQuestionnaireService } from './hosts/admin-questionnaire.service';
import { AdminHostOnboardingController } from './hosts/admin-host-onboarding.controller';
import { AdminHostOnboardingService } from './hosts/admin-host-onboarding.service';
import { AdminHostProfileStatusController } from './hosts/admin-host-profile-status.controller';
import { AdminHostProfileStatusService } from './hosts/admin-host-profile-status.service';
import { HostProfileModule } from '../modules/host-profile/host-profile.module';
import { BusinessHostModule } from '../modules/business-host/business-host.module';
import { AccountDeletionLogModule } from '../account-deletion-log/account-deletion-log.module';

@Module({
  imports: [
    HostCollectionsModule,
    ConfigModule,
    PassportModule.register({ defaultStrategy: 'admin-jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('ADMIN_JWT_SECRET'),
        signOptions: { audience: 'admin' },
      }),
    }),
    TypeOrmModule.forFeature([
      User,
      Role,
      UserRole,
      Referral,
      ReferralPartner,
      AdminSession,
      AdminAuditLog,
      Listing,
      Property,
      IdVerification,
      Report,
      Booking,
      Review,
      Badge,
      UserBadge,
      ContactQuery,
      ContactQueryEvent,
      EarlyAccessSignup,
      BusinessProfile,
      // Report review shows the offending message in thread context.
      Conversation,
      Message,
      // Reel reports: the review screen plays the video, and resolving one can
      // take it down.
      StayMemory,
      // Admin-created hosts: business details, and the set-password invite.
      BusinessHost,
      PasswordResetToken,
      // Verifying a host's phone: the code the host reads back to the admin.
      OtpCode,
      // Cancellation-policy review, and the refund decisions that follow a
      // cancellation under one.
      CancellationPolicy,
      BookingRefundAdjudication,
    ]),
    // Refund adjudication settles through BookingsService.refundBookingPayment
    // — the only path that handles a cart booking's shared PaymentIntent.
    BookingsModule,
    SyncModule,
    ParksModule,
    FairgroundsModule,
    CloudinaryModule,
    ReviewsModule,
    BadgesModule,
    SettingsModule,
    AppVersionModule,
    ReferralCodeModule,
    // Suspending a user has to kick their live chat sockets.
    MessagingModule,
    // Permanently deleting a user shares one routine with the app's own
    // "Delete my account".
    AccountDeletionLogModule,
    // Ticket replies and status changes notify the requester.
    PushModule,
    // Retrying a failed refund from the disputed queue reverses the charge.
    StripeModule,
    // Admin-authored listings go through the same service as the host's own.
    PropertiesModule,
    // Lets admins set a policy on a host's behalf through the same service the
    // host routes use, so both doors write identical rows.
    CancellationPoliciesModule,
    EmailModule,
    // Admins answer the host onboarding questionnaire through the same service.
    FormsModule,
    HostProfileModule,
    BusinessHostModule,
    TwilioModule,
  ],
  controllers: [
    AdminAuthController,
    AdminDashboardController,
    AdminListingsController,
    AdminIdVerificationsController,
    AdminCheckrController,
    AdminReportsController,
    AdminParksController,
    AdminParkChildrenController,
    AdminFairgroundsController,
    AdminUsersController,
    AdminBookingsController,
    AdminConversationsController,
    AdminInsightsController,
    AdminAuditLogController,
    AdminReviewsController,
    AdminBadgesController,
    AdminContactController,
    AdminEarlyAccessController,
    AdminSettingsController,
    AdminAppVersionController,
    AdminInsuranceController,
    AdminCancellationPoliciesController,
    AdminPolicyAuthoringController,
    AdminRefundAdjudicationsController,
    AdminReferralsController,
    AdminHostsController,
    AdminPropertiesController,
    AdminQuestionnaireController,
    AdminHostOnboardingController,
    AdminHostProfileStatusController,
  ],
  providers: [
    AdminAuthService,
    AdminJwtStrategy,
    AdminSeedService,
    AuditLogService,
    AdminListingsService,
    AdminIdVerificationsService,
    AdminCheckrService,
    AdminReportsService,
    AdminParksService,
    AdminParkChildrenService,
    AdminFairgroundsService,
    FairgroundImportService,
    FairgroundBulkEditService,
    ParkImportService,
    ParkBulkEditService,
    AdminUsersService,
    AdminBookingsService,
    AdminConversationsService,
    AdminInsightsService,
    AdminTravelerActivityService,
    AdminReviewsService,
    AdminBadgesService,
    AdminContactService,
    AdminEarlyAccessService,
    AdminInsuranceService,
    AdminCancellationPoliciesService,
    AdminRefundAdjudicationsService,
    AdminReferralsService,
    AttentionService,
    FeedService,
    NowService,
    HealthService,
    TrendService,
    AdminHostsService,
    AdminHostPhoneService,
    AdminPropertiesService,
    AdminQuestionnaireService,
    AdminHostOnboardingService,
    AdminHostProfileStatusService,
  ],
  exports: [AuditLogService],
})
export class AdminModule {}
