import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HostProfileController } from './host-profile.controller';
import { WebhooksController } from './webhooks.controller';
import { AdminHostProfileController } from './admin-host-profile.controller';
import { HostProfileService } from './host-profile.service';
import { CheckrModule } from '../../services/checkr/checkr.module';
import { CloudinaryModule } from '../../services/cloudinary/cloudinary.module';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { Role } from '../../users/entities/role.entity';
import { TermsAcceptance } from '../auth/entities/terms-acceptance.entity';
import { CheckrReport } from '../../services/checkr/entities/checkr-report.entity';
import { BusinessHost } from '../business-host/entities/business-host.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { CancellationPolicy } from '../cancellation-policies/entities/cancellation-policy.entity';
import { AccountDeletionLogModule } from '../../account-deletion-log/account-deletion-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      UserRole,
      Role,
      TermsAcceptance,
      CheckrReport,
      BusinessHost,
      BusinessProfile,
      IdVerification,
      // The account-wide cancellation default shown on both profile endpoints.
      CancellationPolicy,
    ]),
    CheckrModule,
    CloudinaryModule,
    AccountDeletionLogModule,
  ],
  controllers: [
    HostProfileController,
    WebhooksController,
    AdminHostProfileController,
  ],
  providers: [HostProfileService],
  exports: [HostProfileService],
})
export class HostProfileModule {}
