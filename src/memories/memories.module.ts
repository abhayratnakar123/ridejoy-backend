import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StayMemory } from './entities/stay-memory.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { User } from '../users/entities/user.entity';
import { MemoriesService } from './memories.service';
import {
  PropertyMemoriesController,
  TravelerMemoriesController,
} from './memories.controller';

@Module({
  imports: [TypeOrmModule.forFeature([StayMemory, Booking, Property, User])],
  controllers: [PropertyMemoriesController, TravelerMemoriesController],
  providers: [MemoriesService],
  exports: [TypeOrmModule, MemoriesService],
})
export class MemoriesModule {}
