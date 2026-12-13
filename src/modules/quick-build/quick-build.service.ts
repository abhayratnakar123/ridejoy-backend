import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { PropertiesService } from '../properties/properties.service';
import type { UpdatePropertyDto } from '../properties/dto/update-property.dto';
import type {
  QuickBuildAddressDto,
  QuickBuildDto,
} from './dto/quick-build.dto';
import {
  buildListingFields,
  farmSettingsFields,
  photoBucket,
  priceUnit,
} from './quick-build.kinds';

export interface QuickBuildResultItem {
  kind: string;
  id: string | null;
  title: string | null;
  status: string | null;
  price: number;
  priceUnit: string;
  error: string | null;
}

export interface QuickBuildResult {
  listings: QuickBuildResultItem[];
  /** Listings are live either way; the host just can't approve bookings until this is true. */
  idVerified: boolean;
}

/**
 * The tap-to-build onboarding's server half. The website and the app send the
 * same answers here, and get back live listings — no helper tab, no laptop.
 */
@Injectable()
export class QuickBuildService {
  private readonly logger = new Logger(QuickBuildService.name);

  constructor(
    private readonly properties: PropertiesService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfiles: Repository<BusinessProfile>,
  ) {}

  async build(userId: string, dto: QuickBuildDto): Promise<QuickBuildResult> {
    const [user, business] = await Promise.all([
      this.users.findOne({ where: { id: userId } }),
      this.businessProfiles.findOne({ where: { userId } }),
    ]);
    if (!user) throw new BadRequestException('Account not found.');

    const address = dto.address ?? this.profileAddress(user);
    if (!address) {
      throw new BadRequestException(
        'Add your farm’s address first, so riders can find your listings on the map.',
      );
    }

    const farmName =
      dto.farmName?.trim() || business?.businessName?.trim() || '';
    const place = [address.city, address.state].filter(Boolean).join(', ');
    const location = {
      address: address.street,
      city: address.city,
      state: address.state,
      zipcode: address.zipcode,
      country: address.country || 'US',
      latitude: address.latitude,
      longitude: address.longitude,
    };

    const listings: QuickBuildResultItem[] = [];
    // One at a time: each is several writes, and a failure on one tile must
    // not stop the rest from going live.
    for (const item of dto.items) {
      const base = {
        kind: item.kind,
        price: item.price,
        priceUnit: priceUnit(item.kind, item.otherFor),
      };
      let id: string | null = null;
      try {
        ({ id } = await this.properties.createDraft(userId, business?.id));
        const fields = buildListingFields(item, { farmName, place });
        const farm = farmSettingsFields(
          dto.farm,
          String(fields.listingCategory),
        );
        await this.properties.update(userId, id, {
          ...farm,
          ...fields,
          ...location,
          // The item's price and the farm's add-ons share the pricing object.
          pricing: {
            ...(farm.pricing as Record<string, unknown> | undefined),
            ...(fields.pricing as Record<string, unknown>),
          },
          // Same photo buckets the listing wizard fills; the first is the cover.
          [photoBucket(String(fields.listingCategory))]: item.photos ?? [],
        } as UpdatePropertyDto);
        const live = await this.properties.publish(userId, id, {});
        listings.push({
          ...base,
          id,
          title: live.title,
          status: live.status,
          error: null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Quick build failed for ${item.kind} (host ${userId}): ${message}`,
        );
        listings.push({
          ...base,
          id,
          title: null,
          status: id ? 'draft' : null,
          error: message,
        });
      }
    }

    return { listings, idVerified: Boolean(user.idVerified) };
  }

  private profileAddress(user: User): QuickBuildAddressDto | null {
    if (
      !user.addressCity ||
      !user.addressState ||
      user.addressLatitude == null ||
      user.addressLongitude == null
    ) {
      return null;
    }
    return {
      street: user.addressStreet1 ?? '',
      city: user.addressCity,
      state: user.addressState,
      zipcode: user.addressZipcode ?? undefined,
      latitude: Number(user.addressLatitude),
      longitude: Number(user.addressLongitude),
    };
  }
}
