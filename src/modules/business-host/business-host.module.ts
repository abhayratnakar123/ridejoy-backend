import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessHostService } from './business-host.service';
import { BusinessHostController } from './business-host.controller';
import { S3Module } from '../../services/s3/s3.module';
import { User } from '../../users/entities/user.entity';
import { BusinessHost } from './entities/business-host.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { FormSubmission } from '../forms/entities/form-submission.entity';
import { CoHost } from '../cohosts/entities/co-host.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, BusinessHost, Role, UserRole, FormSubmission, CoHost]),
    S3Module,
  ],
  controllers: [BusinessHostController],
  providers: [BusinessHostService],
  exports: [BusinessHostService],
})
export class BusinessHostModule {}
