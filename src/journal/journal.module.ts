import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JournalPhoto } from './entities/journal-photo.entity';
import { User } from '../users/entities/user.entity';
import { Review } from '../reviews/entities/review.entity';
import { JournalService } from './journal.service';
import { JournalMemoriesCron } from './journal-memories.cron';
import { PushModule } from '../services/push/push.module';
import {
  HostGuestBookController,
  TravelerJournalController,
} from './journal.controller';

@Module({
  imports: [TypeOrmModule.forFeature([JournalPhoto, User, Review]), PushModule],
  controllers: [TravelerJournalController, HostGuestBookController],
  providers: [JournalService, JournalMemoriesCron],
})
export class JournalModule {}
