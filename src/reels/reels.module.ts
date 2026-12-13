import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StayMemory } from '../memories/entities/stay-memory.entity';
import { MemoryLike } from '../memories/entities/memory-like.entity';
import { MemorySave } from '../memories/entities/memory-save.entity';
import { User } from '../users/entities/user.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { AnalyticsModule } from '../analytics/analytics.module';
import { ReportsModule } from '../reports/reports.module';
import { ReelsService } from './reels.service';
import { ReelsController, TravelerReelsController } from './reels.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StayMemory,
      MemoryLike,
      MemorySave,
      User,
      Property,
    ]),
    AnalyticsModule,
    // Reporting a reel reuses ReportsService rather than writing a second path
    // into the moderation queue.
    ReportsModule,
  ],
  controllers: [ReelsController, TravelerReelsController],
  providers: [ReelsService],
  exports: [ReelsService],
})
export class ReelsModule {}
