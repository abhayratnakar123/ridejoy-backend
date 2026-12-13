import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../../users/entities/user.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { PropertiesModule } from '../properties/properties.module';
import { QuickBuildController } from './quick-build.controller';
import { QuickBuildService } from './quick-build.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, BusinessProfile]),
    PropertiesModule,
  ],
  controllers: [QuickBuildController],
  providers: [QuickBuildService],
})
export class QuickBuildModule {}
