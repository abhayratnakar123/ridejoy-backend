import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEvent } from './entities/user-event.entity';
import { ListingMetricDaily } from './entities/listing-metric-daily.entity';
import { AnalyticsService } from './analytics.service';
import { AnalyticsCronService } from './analytics.cron';
import { ClientEventsController } from './client-events.controller';

@Module({
  imports: [TypeOrmModule.forFeature([UserEvent, ListingMetricDaily])],
  controllers: [ClientEventsController],
  providers: [AnalyticsService, AnalyticsCronService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
