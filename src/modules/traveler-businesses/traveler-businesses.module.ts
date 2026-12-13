import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { Property } from '../properties/entities/property.entity';
import { TravelerFavorite } from '../traveler-favorites/entities/traveler-favorite.entity';
import { TravelerBusinessesController } from './traveler-businesses.controller';
import { TravelerBusinessesService } from './traveler-businesses.service';

@Module({
  imports: [TypeOrmModule.forFeature([BusinessProfile, Property, TravelerFavorite])],
  controllers: [TravelerBusinessesController],
  providers: [TravelerBusinessesService],
  exports: [TravelerBusinessesService],
})
export class TravelerBusinessesModule {}
