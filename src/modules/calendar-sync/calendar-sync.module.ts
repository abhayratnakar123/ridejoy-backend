import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AvailabilityModule } from '../../availability/availability.module';
import { PropertyCalendar } from '../properties/entities/property-calendar.entity';
import { Property } from '../properties/entities/property.entity';
import { PropertiesModule } from '../properties/properties.module';
import {
  CalendarExportController,
  CalendarSyncController,
  FarmCalendarSyncController,
} from './calendar-sync.controller';
import { CalendarSyncService } from './calendar-sync.service';
import { CalendarExportToken } from './entities/calendar-export-token.entity';
import { CalendarFarmToken } from './entities/calendar-farm-token.entity';
import { CalendarFeedTarget } from './entities/calendar-feed-target.entity';
import { CalendarFeedBlock } from './entities/calendar-feed-block.entity';
import { CalendarFeed } from './entities/calendar-feed.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CalendarFeed,
      CalendarFeedBlock,
      CalendarExportToken,
      CalendarFarmToken,
      CalendarFeedTarget,
      Property,
      PropertyCalendar,
    ]),
    PropertiesModule,
    AvailabilityModule,
  ],
  controllers: [
    CalendarSyncController,
    FarmCalendarSyncController,
    CalendarExportController,
  ],
  providers: [CalendarSyncService],
})
export class CalendarSyncModule {}
