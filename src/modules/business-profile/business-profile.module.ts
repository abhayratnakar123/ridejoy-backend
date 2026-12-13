import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessProfileController } from './business-profile.controller';
import { BusinessProfileService } from './business-profile.service';
import { User } from '../../users/entities/user.entity';
import { BusinessProfile } from './entities/business-profile.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User, BusinessProfile])],
  controllers: [BusinessProfileController],
  providers: [BusinessProfileService],
  exports: [BusinessProfileService],
})
export class BusinessProfileModule {}
