import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoHostsController } from './cohosts.controller';
import { CoHostsService } from './cohosts.service';
import { EmailModule } from '../../services/email/email.module';
import { CoHost } from './entities/co-host.entity';
import { BusinessHost } from '../business-host/entities/business-host.entity';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';

@Module({
  imports: [TypeOrmModule.forFeature([CoHost, BusinessHost, User, Role, UserRole]), EmailModule],
  controllers: [CoHostsController],
  providers: [CoHostsService],
  exports: [CoHostsService],
})
export class CoHostsModule {}
