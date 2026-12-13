import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TravelerFavoritesController } from './traveler-favorites.controller';
import { TravelerFavoritesService } from './traveler-favorites.service';
import { FavoriteCollectionsController } from './favorite-collections.controller';
import { TravelerFavorite } from './entities/traveler-favorite.entity';
import { Property } from '../properties/entities/property.entity';
import { User } from '../../users/entities/user.entity';
import { ReviewsModule } from '../../reviews/reviews.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([TravelerFavorite, Property, User]),
    ReviewsModule,
  ],
  controllers: [TravelerFavoritesController, FavoriteCollectionsController],
  providers: [TravelerFavoritesService],
  exports: [TravelerFavoritesService],
})
export class TravelerFavoritesModule {}
