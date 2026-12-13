import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TravelerFavorite } from './entities/traveler-favorite.entity';
import { Property } from '../properties/entities/property.entity';
import { ReviewsService } from '../../reviews/reviews.service';

@Injectable()
export class TravelerFavoritesService {
  constructor(
    @InjectRepository(TravelerFavorite)
    private readonly favoriteRepo: Repository<TravelerFavorite>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    private readonly reviewsService: ReviewsService,
  ) {}

  async addFavorite(userId: string, propertyId: string): Promise<any> {
    // 1. Verify property exists and is active
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId, status: 'active' },
    });
    if (!property) {
      throw new NotFoundException('Property not found or is not active');
    }

    // 2. Check if already favorited
    const existing = await this.favoriteRepo.findOne({
      where: { userId, propertyId },
    });
    if (existing) {
      return { message: 'Property already favorited', favoriteId: existing.id };
    }

    // 3. Save favorite
    const favorite = this.favoriteRepo.create({ userId, propertyId });
    const saved = await this.favoriteRepo.save(favorite);

    return {
      message: 'Property marked as favorite successfully',
      favoriteId: saved.id,
    };
  }

  async removeFavorite(userId: string, propertyId: string): Promise<any> {
    const favorite = await this.favoriteRepo.findOne({
      where: { userId, propertyId },
    });
    if (!favorite) {
      throw new NotFoundException('Favorite record not found');
    }

    await this.favoriteRepo.delete(favorite.id);
    // Un-hearting a stay takes it out of the rider's collections too.
    await this.favoriteRepo.query(
      `DELETE FROM favorite_collection_items i USING favorite_collections c
        WHERE i.collection_id = c.id AND c.user_id = $1 AND i.property_id = $2`,
      [userId, propertyId],
    );
    return { message: 'Property removed from favorites successfully' };
  }

  async getFavorites(userId: string): Promise<any[]> {
    const favorites = await this.favoriteRepo.find({
      where: { userId },
      relations: ['property', 'property.media'],
      order: { createdAt: 'DESC' },
    });

    const active = favorites.filter(
      (fav) => fav.property && fav.property.status === 'active',
    );

    const ratings = await this.reviewsService.ratingsForProperties(
      active.map((fav) => fav.property.id),
    );

    return active.map((fav) => {
        const p = fav.property;
        // Find isCover media or fall back to the first available media item
        const coverMedia =
          p.media?.find((m) => m.isCover) ?? p.media?.[0] ?? null;

        return {
          id: p.id,
          title: p.title,
          description: p.description,
          city: p.city,
          state: p.state,
          country: p.country,
          propertyType: p.propertyType,
          listingCategory: p.listingCategory,
          listingSubType: p.listingSubType,
          basePrice: p.basePrice,
          currency: p.currency,
          guestCapacity: p.guestCapacity,
          minGuestCapacity: p.minGuestCapacity ?? null,
          bedrooms: p.bedrooms,
          beds: p.beds,
          bathrooms: p.bathrooms,
          availabilityType: p.availabilityType,
          hostId: p.ownerId,
          publishedAt: p.publishedAt?.toISOString() ?? null,
          coverImage: coverMedia?.url ?? null,
          rating: ratings.get(p.id) ?? { average: 0, count: 0 },
          favoritedAt: fav.createdAt.toISOString(),
        };
      });
  }
}
