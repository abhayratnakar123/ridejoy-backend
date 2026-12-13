import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { Property } from '../properties/entities/property.entity';
import { TravelerFavorite } from '../traveler-favorites/entities/traveler-favorite.entity';
import { BusinessListQueryDto } from './dto/business-list-query.dto';

/**
 * Public (traveler-facing) browse of host **business profiles**.
 *
 * A business profile is publicly visible whenever its owner has at least one
 * live listing (an `active`, non-deleted `Property` with a `published` listing
 * row). There is no ID or insurance verification gate: admins decide what goes
 * live when they publish, and every published listing is shown to travelers.
 */
@Injectable()
export class TravelerBusinessesService {
  constructor(
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepo: Repository<BusinessProfile>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(TravelerFavorite)
    private readonly favoriteRepo: Repository<TravelerFavorite>,
  ) {}

  // Correlated EXISTS: the owner has ≥1 live (active + published) listing.
  private readonly hasLiveListingSql = `EXISTS (
    SELECT 1 FROM properties p
    INNER JOIN listings l ON l.property_id = p.id AND l.status = 'published'
    WHERE p.owner_id = bp.user_id AND p.status = 'active' AND p.deleted_at IS NULL
  )`;

  /**
   * Paginated list of verified business profiles that have at least one live
   * listing. Each item carries a listing count and a representative cover image.
   */
  async listVerifiedBusinesses(dto: BusinessListQueryDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.businessProfileRepo
      .createQueryBuilder('bp')
      .innerJoinAndSelect('bp.user', 'user')
      .where(this.hasLiveListingSql)
      .orderBy('bp.updatedAt', 'DESC')
      .skip(skip)
      .take(limit);

    if (dto.state) {
      qb.andWhere('LOWER(bp.businessState) = LOWER(:state)', { state: dto.state });
    }
    if (dto.city) {
      qb.andWhere('LOWER(bp.businessCity) LIKE LOWER(:city)', { city: `%${dto.city}%` });
    }

    const [profiles, total] = await qb.getManyAndCount();

    const statsByOwner = await this.loadListingStats(profiles.map((p) => p.userId));

    const data = profiles.map((bp) => {
      const stats = statsByOwner.get(bp.userId) ?? { count: 0, coverImage: null };
      return {
        id: bp.id,
        hostId: bp.userId,
        businessName: bp.businessName,
        city: bp.businessCity,
        state: bp.businessState,
        offersOvernightBoarding: bp.offersOvernightBoarding,
        offersHumanLodging: bp.offersHumanLodging,
        offersHaulInSpot: bp.offersHaulInSpot,
        offersLayover: bp.offersLayover,
        offersGuidedOvernight: bp.offersGuidedOvernight,
        offersGuidedDayOnly: bp.offersGuidedDayOnly,
        ridingOpportunities: bp.ridingOpportunities,
        maxGuests: bp.maxGuests,
        maxHorses: bp.maxHorses,
        host: {
          firstName: bp.user?.firstName ?? null,
          lastName: bp.user?.lastName ?? null,
          profilePhotoUrl: bp.user?.profilePhotoUrl ?? null,
        },
        listingCount: stats.count,
        coverImage: stats.coverImage,
      };
    });

    return { data, total, page, limit };
  }

  /**
   * Live listings for one business profile. Returns 404 only when the
   * business profile does not exist.
   */
  async getBusinessListings(
    businessProfileId: string,
    dto: BusinessListQueryDto,
    userId: string | null = null,
  ) {
    const bp = await this.businessProfileRepo
      .createQueryBuilder('bp')
      .innerJoinAndSelect('bp.user', 'user')
      .where('bp.id = :id', { id: businessProfileId })
      .getOne();

    if (!bp) {
      throw new NotFoundException('Business not found or not available');
    }

    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.propertyRepo
      .createQueryBuilder('property')
      .innerJoin(
        'listings',
        'listing',
        'listing.property_id = property.id AND listing.status = :listingStatus',
        { listingStatus: 'published' },
      )
      .leftJoin('property.media', 'media')
      .select([
        'property.id',
        'property.title',
        'property.description',
        'property.city',
        'property.state',
        'property.country',
        'property.latitude',
        'property.longitude',
        'property.propertyType',
        'property.listingCategory',
        'property.listingSubType',
        'property.basePrice',
        'property.pricing',
        'property.currency',
        'property.guestCapacity',
        'property.minGuestCapacity',
        'property.bedrooms',
        'property.beds',
        'property.bathrooms',
        'property.availabilityType',
        'property.ownerId',
        'property.publishedAt',
        'media.id',
        'media.url',
        'media.mediaType',
        'media.isCover',
        'media.displayOrder',
      ])
      .where('property.ownerId = :ownerId', { ownerId: bp.userId })
      .andWhere('property.status = :active', { active: 'active' })
      .andWhere('property.deletedAt IS NULL')
      .orderBy('property.publishedAt', 'DESC')
      .skip(skip)
      .take(limit);

    const [properties, total] = await qb.getManyAndCount();

    // Resolve which listings this (optional) user has favorited, in one query.
    let favoritedIds = new Set<string>();
    if (userId && properties.length > 0) {
      const favs = await this.favoriteRepo.find({
        where: { userId, propertyId: In(properties.map((p) => p.id)) },
        select: ['propertyId'],
      });
      favoritedIds = new Set(favs.map((f) => f.propertyId));
    }

    const data = properties.map((p) => this.toListingCard(p, favoritedIds.has(p.id)));

    return {
      business: {
        id: bp.id,
        hostId: bp.userId,
        businessName: bp.businessName,
        city: bp.businessCity,
        state: bp.businessState,
        host: {
          firstName: bp.user?.firstName ?? null,
          lastName: bp.user?.lastName ?? null,
          profilePhotoUrl: bp.user?.profilePhotoUrl ?? null,
        },
      },
      data,
      total,
      page,
      limit,
    };
  }

  /**
   * For the given owner ids, count live listings and pick one representative
   * cover image per owner — in a single query.
   */
  private async loadListingStats(
    ownerIds: string[],
  ): Promise<Map<string, { count: number; coverImage: string | null }>> {
    const statsByOwner = new Map<string, { count: number; coverImage: string | null }>();
    if (ownerIds.length === 0) return statsByOwner;

    const properties = await this.propertyRepo
      .createQueryBuilder('p')
      .innerJoin(
        'listings',
        'listing',
        'listing.property_id = p.id AND listing.status = :listingStatus',
        { listingStatus: 'published' },
      )
      .leftJoin('p.media', 'media')
      .select([
        'p.id',
        'p.ownerId',
        'p.publishedAt',
        'media.url',
        'media.isCover',
        'media.mediaType',
        'media.displayOrder',
      ])
      .where('p.ownerId IN (:...ownerIds)', { ownerIds })
      .andWhere('p.status = :active', { active: 'active' })
      .andWhere('p.deletedAt IS NULL')
      .orderBy('p.publishedAt', 'DESC')
      .getMany();

    for (const prop of properties) {
      const entry = statsByOwner.get(prop.ownerId) ?? { count: 0, coverImage: null };
      entry.count += 1;
      if (!entry.coverImage) {
        entry.coverImage = this.pickCoverImage(prop);
      }
      statsByOwner.set(prop.ownerId, entry);
    }

    return statsByOwner;
  }

  private pickCoverImage(property: Property): string | null {
    const photos = (property.media ?? [])
      .filter((m) => m.mediaType !== 'video')
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    return photos.find((m) => m.isCover)?.url ?? photos[0]?.url ?? null;
  }

  private toListingCard(property: Property, isFavorited: boolean) {
    const photos = (property.media ?? [])
      .filter((m) => m.mediaType !== 'video')
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    const coverImage = photos.find((m) => m.isCover)?.url ?? photos[0]?.url ?? null;

    return {
      id: property.id,
      title: property.title,
      description: property.description,
      city: property.city,
      state: property.state,
      country: property.country,
      latitude: property.latitude,
      longitude: property.longitude,
      propertyType: property.propertyType,
      listingCategory: property.listingCategory,
      listingSubType: property.listingSubType,
      basePrice: property.basePrice,
      pricing: property.pricing,
      currency: property.currency,
      guestCapacity: property.guestCapacity,
      minGuestCapacity: property.minGuestCapacity ?? null,
      bedrooms: property.bedrooms,
      beds: property.beds,
      bathrooms: property.bathrooms,
      availabilityType: property.availabilityType,
      hostId: property.ownerId,
      publishedAt: property.publishedAt?.toISOString() ?? null,
      coverImage,
      media: photos.map((m) => ({
        id: m.id,
        url: m.url,
        mediaType: m.mediaType,
        isCover: m.isCover,
        displayOrder: m.displayOrder,
      })),
      isFavorited,
    };
  }
}
