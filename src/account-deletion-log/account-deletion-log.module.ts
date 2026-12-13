import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountDeletionLog } from './entities/account-deletion-log.entity';
import { AccountDeletionLogService } from './account-deletion-log.service';
import { AccountErasureService } from './account-erasure.service';

@Module({
  imports: [TypeOrmModule.forFeature([AccountDeletionLog])],
  providers: [AccountDeletionLogService, AccountErasureService],
  exports: [AccountDeletionLogService, AccountErasureService, TypeOrmModule],
})
export class AccountDeletionLogModule {}
