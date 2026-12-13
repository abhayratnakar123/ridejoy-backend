import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TravelerProfileController } from './traveler-profile.controller';
import { TravelerProfileService } from './traveler-profile.service';
import { TravelerProfile } from './entities/traveler-profile.entity';
import { CloudinaryModule } from '../../services/cloudinary/cloudinary.module';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { Role } from '../../users/entities/role.entity';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { CoHostsModule } from '../cohosts/cohosts.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TravelerProfile,
      User,
      UserRole,
      Role,
      IdVerification,
    ]),
    CloudinaryModule,
    CoHostsModule,
  ],
  controllers: [TravelerProfileController],
  providers: [TravelerProfileService],
  exports: [TravelerProfileService],
})
export class TravelerProfileModule {}
