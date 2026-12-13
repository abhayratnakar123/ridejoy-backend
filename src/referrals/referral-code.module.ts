import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { Referral } from '../users/entities/referral.entity';
import { ReferralPartner } from './entities/referral-partner.entity';
import { ReferralCodeService } from './referral-code.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Referral, ReferralPartner])],
  providers: [ReferralCodeService],
  exports: [ReferralCodeService],
})
export class ReferralCodeModule {}
