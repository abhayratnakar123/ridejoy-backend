import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { Referral } from '../users/entities/referral.entity';
import { ReferralPartner } from './entities/referral-partner.entity';
import { ReferralCodeModule } from './referral-code.module';
import { ReferralsController } from './referrals.controller';
import { ReferralsService } from './referrals.service';

/**
 * User-facing referral endpoints. Kept separate from ReferralCodeModule so the
 * shared code service can stay a providers-only module that AuthModule and
 * AdminModule import without also pulling in these routes.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([User, Referral, ReferralPartner]),
    ReferralCodeModule,
  ],
  controllers: [ReferralsController],
  providers: [ReferralsService],
})
export class ReferralsModule {}
