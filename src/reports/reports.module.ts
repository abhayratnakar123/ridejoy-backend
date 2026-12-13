import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StayMemory } from '../memories/entities/stay-memory.entity';
import { Message } from '../messaging/entities/message.entity';
import { MessagingModule } from '../messaging/messaging.module';
import { User } from '../users/entities/user.entity';
import { Report } from './entities/report.entity';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Report, Message, User, StayMemory]),
    // Message reports reuse the chat participant check rather than
    // re-implementing co-host resolution.
    MessagingModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
  // ReelsService exposes the same filing logic under /traveler/reels/:id/report
  // rather than duplicating the target resolution and duplicate guard.
  exports: [TypeOrmModule, ReportsService],
})
export class ReportsModule {}
