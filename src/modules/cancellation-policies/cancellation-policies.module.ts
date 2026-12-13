import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Property } from '../properties/entities/property.entity';
import { PropertiesModule } from '../properties/properties.module';
import { CancellationPoliciesService } from './cancellation-policies.service';
import { HostCancellationPoliciesController } from './host-cancellation-policies.controller';
import { HostAccountCancellationPolicyController } from './host-account-cancellation-policy.controller';
import { CancellationPolicy } from './entities/cancellation-policy.entity';
import { User } from '../../users/entities/user.entity';

/**
 * Host-facing cancellation policies at both levels — the account-wide default
 * set from the host's profile, and per-listing overrides.
 *
 * The admin review side lives in `src/admin/queues/` with the other review
 * queues; this module only exports the entity registration and the service so
 * those can read policies without importing the host controller.
 */
@Module({
  imports: [
    PropertiesModule,
    // `User` carries the host-level default (`default_cancellation_preset` /
    // `default_cancellation_policy_id`), which every host-scope operation reads.
    TypeOrmModule.forFeature([CancellationPolicy, Property, User]),
  ],
  controllers: [
    HostAccountCancellationPolicyController,
    HostCancellationPoliciesController,
  ],
  providers: [CancellationPoliciesService],
  exports: [CancellationPoliciesService, TypeOrmModule],
})
export class CancellationPoliciesModule {}
