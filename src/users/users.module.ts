import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AccountDeletionLogModule } from '../account-deletion-log/account-deletion-log.module';

@Module({
  imports: [TypeOrmModule.forFeature([User]), AccountDeletionLogModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [TypeOrmModule],
})
export class UsersModule {}
