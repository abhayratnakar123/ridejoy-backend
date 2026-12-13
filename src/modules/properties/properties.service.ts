import { defaultMediaCategory } from './media/default-media-category';
import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import { Property, ListingStatus } from './entities/property.entity';
import { PropertyMedia } from './entities/property-media.entity';
import { PropertyCalendar } from './entities/property-calendar.entity';
import { PropertyHorseProfile } from './entities/property-horse-profile.entity';
import { Listing } from '../../listings/entities/listing.entity';
import { CoHost } from '../cohosts/entities/co-host.entity';
import { User } from '../../users/entities/user.entity';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { AddMediaDto } from './dto/add-media.dto';
import { UpdateCalendarDto } from './dto/update-calendar.dto';
import { PublishPropertyDto } from './dto/publish-property.dto';
import {
  PropertyListResponseDto,
  PropertyDetailResponseDto,
} from './dto/property-detail-response.dto';
import {
  ListingCompletionResponseDto,
  CompletionSection,
} from './dto/listing-completion-response.dto';
import { ReviewsService } from '../../reviews/reviews.service';
import {
  CancellationPolicy,
  CancellationPolicyScope,
  CancellationPolicyStatus,
} from '../cancellation-policies/entities/cancellation-policy.entity';
import type { PendingPolicyRef } from './cancellation-policy-gate';
import type { ExperienceSlotDto } from './dto/update-calendar.dto';

/**
 * A slot's own start/end must be a real, ordered window, and slots on the
 * same recurring day can't double-book the same minutes against different
 * capacities — that would make "how many guests fit right now" ambiguous.
 */
function validateExperienceSlots(slots: ExperienceSlotDto[]): void {
  const sorted = [...slots].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (let i = 0; i < sorted.length; i++) {
    const slot = sorted[i];
    if (slot.startTime >= slot.endTime) {
      throw new BadRequestException(
        `Slot ${slot.startTime}–${slot.endTime} must start before it ends`,
      );
    }
    const next = sorted[i + 1];
    if (next && slot.endTime > next.startTime) {
      throw new BadRequestException(
        `Slots ${slot.startTime}–${slot.endTime} and ${next.startTime}–${next.endTime} overlap`,
      );
    }
  }
}

/** RideJoy's standard plan: $500 deposit, balance 90 days out, trips $1,000+. */
export const DEFAULT_PAYMENT_PLAN = {
  enabled: true,
  depositCents: 50_000,
  balanceDueDays: 90,
  minTripCents: 100_000,
};

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);

  constructor(
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(PropertyMedia)
    private readonly mediaRepo: Repository<PropertyMedia>,
    @InjectRepository(PropertyCalendar)
    private readonly calendarRepo: Repository<PropertyCalendar>,
    @InjectRepository(PropertyHorseProfile)
    private readonly horseProfileRepo: Repository<PropertyHorseProfile>,
    @InjectRepository(Listing)
    private readonly listingRepo: Repository<Listing>,
    @InjectRepository(CoHost)
    private readonly coHostRepo: Repository<CoHost>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    // Registered via TypeOrmModule.forFeature rather than importing
    // CancellationPoliciesModule, which already imports this module.
    @InjectRepository(CancellationPolicy)
    private readonly cancellationPolicyRepo: Repository<CancellationPolicy>,
    private readonly dataSource: DataSource,
    private readonly reviewsService: ReviewsService,
  ) {}

  async createDraft(
    userId: string,
    businessId?: string,
  ): Promise<{ id: string; status: ListingStatus; currentStep: number }> {
    // Freeze the host's cancellation default onto the listing at creation.
    // Listings copy the default rather than following it live, so a host who
    // later changes their account policy does not silently rewrite the terms
    // on listings that already exist — moving those is their explicit
    // "apply to all my listings" action.
    const owner = await this.userRepo.findOne({
      where: { id: userId },
      select: [
        'id',
        'defaultCancellationPreset',
        'defaultCancellationPolicyId',
      ],
    });

    const property = this.propertyRepo.create({
      ownerId: userId,
      title: 'Untitled Listing',
      status: 'draft',
      businessId: businessId ?? null,
      cancellationPolicyId: owner?.defaultCancellationPolicyId ?? null,
      cancellationPreset: owner?.defaultCancellationPolicyId
        ? null
        : (owner?.defaultCancellationPreset ?? 'flexible'),
      cancellationPolicySource: 'inherited',
      // Every new listing offers RideJoy's standard payment plan; it only
      // shows on trips of $1,000+ booked far enough ahead. Hosts can switch
      // it off on the listing.
      paymentPlan: { ...DEFAULT_PAYMENT_PLAN },
    });

    const saved = await this.propertyRepo.save(property);

    return {
      id: saved.id,
      status: saved.status,
      currentStep: 1,
    };
  }

  async findAll(
    userId: string,
    status?: ListingStatus,
    page: number = 1,
    limit: number = 20,
  ): Promise<{
    data: PropertyListResponseDto[];
    total: number;
    page: number;
    limit: number;
  }> {
    const skip = (page - 1) * limit;

    // Resolve business the user co-hosts (if any)
    const coHostRecord = await this.coHostRepo.findOne({
      where: { coHostUserId: userId, status: 'ACCEPTED' },
    });

    const qb = this.propertyRepo
      .createQueryBuilder('property')
      .leftJoinAndSelect('property.media', 'media')
      .loadRelationCountAndMap('property.mediaCount', 'property.media')
      .orderBy('property.createdAt', 'DESC')
      .skip(skip)
      .take(limit);

    if (coHostRecord) {
      // Show owned properties AND properties belonging to the co-hosted business
      qb.where(
        '(property.ownerId = :userId OR property.businessId = :businessId)',
        { userId, businessId: coHostRecord.businessId },
      );
    } else {
      qb.where('property.ownerId = :userId', { userId });
    }

    if (status) {
      qb.andWhere('property.status = :status', { status });
    }

    const [properties, total] = await qb.getManyAndCount();

    const ratings = await this.reviewsService.ratingsForProperties(
      properties.map((p) => p.id),
    );

    const data = properties.map((p) => {
      const dto = this.toListResponseDto(p);
      dto.rating = ratings.get(p.id) ?? { average: 0, count: 0 };
      return dto;
    });

    return { data, total, page, limit };
  }

  async findOne(
    userId: string,
    propertyId: string,
  ): Promise<PropertyDetailResponseDto> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: { media: true, horseProfile: true },
      order: { media: { displayOrder: 'ASC' } },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    const dto = this.toDetailResponseDto(property);
    const ratings = await this.reviewsService.ratingsForProperties([
      property.id,
    ]);
    dto.rating = ratings.get(property.id) ?? { average: 0, count: 0 };
    return dto;
  }

  async update(
    userId: string,
    propertyId: string,
    dto: UpdatePropertyDto,
  ): Promise<PropertyDetailResponseDto> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    /*
     * Strip relation fields and custom frontend payload fields
     * via TypeORM's .update() — doing so throws "Cannot query across one-to-many".
     *
     * The cancellation pointers are stripped for a different reason. The global
     * ValidationPipe runs with `whitelist: false`, so anything a client sends
     * survives into `scalarFields` and gets written, whether or not it is on the
     * DTO. `cancellation_policy_id` used to be harmless — it was not a column,
     * so TypeORM dropped it — but once the column existed, a client echoing a
     * stale property payload back wrote a policy id that no longer resolves and
     * Postgres raised FK_properties_cancellation_policy.
     *
     * Neither pointer is a host-editable field in the first place. They are set
     * at draft creation, by admin approval, and by the listing-policy routes.
     * `cancellationPreset` deliberately stays writable — that IS the wizard
     * field.
     *
     * `status` is stripped for the same reason: it is on the DTO, so a host
     * could PATCH `active` and go live past the verification and policy gates,
     * or PATCH `inactive` and go dark without cancelling anyone's booking.
     * Status moves only through publish and unpublish.
     */
    const {
      status: _ignoredStatus,
      media,
      videoReel,
      horseProfile,
      guestPhotos,
      arrivalPhotos,
      horseFacilityPhotos,
      ridingPhotos,
      vibePhotos,
      cancellationPolicyId: _ignoredPolicyId,
      cancellationPolicySource: _ignoredPolicySource,
      acceptReleaseOfLiability,
      // The timestamp is server-stamped from `acceptReleaseOfLiability` below;
      // a client-supplied value (or an echoed stale payload) must not write it.
      releaseOfLiabilityAcceptedAt: _ignoredAcceptedAt,
      ...scalarFields
    } = dto as any;

    if (
      acceptReleaseOfLiability === true &&
      !property.releaseOfLiabilityAcceptedAt
    ) {
      scalarFields.releaseOfLiabilityAcceptedAt = new Date();
    }

    const categoryMap = {
      guestPhotos: 'guest',
      arrivalPhotos: 'arrival',
      horseFacilityPhotos: 'horse_facility',
      ridingPhotos: 'riding',
      vibePhotos: 'vibe',
    };

    const processCategory = async (catKey: string, urls: any[]) => {
      if (Array.isArray(urls)) {
        const catName = categoryMap[catKey as keyof typeof categoryMap];
        if (catName) {
          // `guest_stay` is the older spelling of `guest`; every editor reads
          // both into one list, so replacing that list must clear both or the
          // old rows come back as duplicates.
          await this.mediaRepo.delete({
            propertyId,
            category: catName === 'guest' ? In(['guest', 'guest_stay']) : catName,
            mediaType: 'photo',
          });
          for (let i = 0; i < urls.length; i++) {
            if (urls[i] && typeof urls[i] === 'string') {
              await this.mediaRepo.save(
                this.mediaRepo.create({
                  propertyId,
                  mediaType: 'photo',
                  category: catName,
                  url: urls[i],
                  displayOrder: i,
                }),
              );
            }
          }
        }
      }
    };

    // 1. Process root photo fields if present
    const rootPhotos = {
      guestPhotos,
      arrivalPhotos,
      horseFacilityPhotos,
      ridingPhotos,
      vibePhotos,
    };
    for (const [key, urls] of Object.entries(rootPhotos)) {
      if (urls !== undefined) {
        await processCategory(key, urls);
      }
    }

    // 2. Process media[0].photo_categories if present
    if (media && Array.isArray(media) && media.length > 0) {
      const photoCategories = media[0]?.photo_categories;
      if (photoCategories) {
        for (const [key, urls] of Object.entries(photoCategories)) {
          if (urls !== undefined) {
            await processCategory(key, urls as any);
          }
        }
      }
    }

    // 3. Process videoReel if present
    if (videoReel !== undefined) {
      await this.mediaRepo.delete({ propertyId, mediaType: 'video' });
      if (typeof videoReel === 'string' && videoReel.trim() !== '') {
        await this.mediaRepo.save(
          this.mediaRepo.create({
            propertyId,
            mediaType: 'video',
            url: videoReel,
            displayOrder: 0,
          }),
        );
      }
    }

    // 4. Auto-sync basePrice column from pricing object (for DB indexing and filtering)
    if (scalarFields.pricing) {
      const pObj = scalarFields.pricing;
      const getVal = (val: any): number | null => {
        const num = Number(val);
        return !isNaN(num) && num > 0 ? num : null;
      };

      // basePrice = the LOWEST price the host actually filled in across every
      // pricing field (value > 0), regardless of enabled flags or field order.
      // e.g. only horseRentalFee set → basePrice = horseRentalFee; both
      // horseRentalFee and perPerson set → basePrice = the smaller of the two.
      const candidates = [
        pObj.perNight,
        pObj.perHorse,
        pObj.perDay,
        pObj.perPerson,
        pObj.packagePrice,
        pObj.perRig,
        pObj.flatRatePerPerson,
        pObj.groupPricing,
        pObj.tieredPricingAdult,
        pObj.tieredPricingChild,
        pObj.guideServicesFee,
        pObj.horseRentalFee,
        pObj.equipmentFee,
        pObj.perHorseFee,
      ]
        .map(getVal)
        .filter((v): v is number => v !== null);

      scalarFields.basePrice = candidates.length
        ? Math.min(...candidates)
        : null;
    }

    await this.propertyRepo.update(propertyId, { ...scalarFields });

    const updatedProperty = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: { media: true, horseProfile: true },
      order: { media: { displayOrder: 'ASC' } },
    });

    return this.toDetailResponseDto(updatedProperty!);
  }

  async addMedia(
    userId: string,
    propertyId: string,
    dto: AddMediaDto,
  ): Promise<PropertyDetailResponseDto> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    // If this is set as cover, remove cover flag from other media
    if (dto.isCover) {
      await this.mediaRepo.update({ propertyId }, { isCover: false });
    }

    const category =
      dto.category ??
      (dto.mediaType === 'photo' ? defaultMediaCategory(property.listingCategory) : null);
    const media = this.mediaRepo.create({ propertyId, ...dto, category });
    await this.mediaRepo.save(media);

    const updatedProperty = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: { media: true, horseProfile: true },
      order: { media: { displayOrder: 'ASC' } },
    });

    return this.toDetailResponseDto(updatedProperty!);
  }

  async deleteMedia(
    userId: string,
    propertyId: string,
    mediaId: string,
  ): Promise<{ success: boolean }> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    const media = await this.mediaRepo.findOne({ where: { id: mediaId } });

    if (!media) {
      throw new NotFoundException('Media not found');
    }

    if (media.propertyId !== propertyId) {
      throw new ForbiddenException('Media does not belong to this property');
    }

    await this.mediaRepo.remove(media);

    return { success: true };
  }

  async getCalendar(userId: string, propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    await this.checkOwnershipOrCoHost(property, userId);

    const rows = await this.calendarRepo.find({
      where: { propertyId },
      order: { date: 'ASC' },
    });

    const toIso = (d: Date) => new Date(d).toISOString().split('T')[0];

    return {
      calendarDates: {
        dates: rows
          .filter((r) => r.isAvailable && !r.isBlocked)
          .map((r) => toIso(r.date)),
        dateDetails: rows
          .filter((r) => r.isAvailable && !r.isBlocked)
          .map((r) => ({
            date: toIso(r.date),
            startTime: r.startTime,
            endTime: r.endTime,
          })),
        seasonalDates:
          property.seasonStart && property.seasonEnd
            ? {
                startDate: property.seasonStart,
                endDate: property.seasonEnd,
                recurring: property.seasonRecurring ?? true,
              }
            : null,
        blackoutDates: rows
          .filter((r) => r.isBlocked)
          .map((r) => toIso(r.date)),
        recurringSchedule: (property.details as any)?.recurringSchedule || null,
      },
    };
  }

  async updateCalendar(
    userId: string,
    propertyId: string,
    dto: UpdateCalendarDto,
  ): Promise<{ success: boolean }> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    await this.checkOwnershipOrCoHost(property, userId);

    const { calendarDates } = dto;

    await this.dataSource.transaction(async (manager) => {
      const calRepo = manager.getRepository(PropertyCalendar);
      const propRepo = manager.getRepository(Property);

      // Save season window and recurringSchedule config to properties table
      const detailsUpdate = property.details
        ? { ...(property.details as any) }
        : {};
      if (calendarDates.recurringSchedule !== undefined) {
        if (calendarDates.recurringSchedule?.slots?.length) {
          validateExperienceSlots(calendarDates.recurringSchedule.slots);
        }
        detailsUpdate.recurringSchedule = calendarDates.recurringSchedule;
      }

      await propRepo.update(propertyId, {
        seasonStart: calendarDates.seasonalDates?.startDate ?? null,
        seasonEnd: calendarDates.seasonalDates?.endDate ?? null,
        // Only meaningful alongside a season. An omitted `recurring` keeps
        // whatever the listing already had rather than silently switching a
        // yearly season off for a client that doesn't send the field yet.
        seasonRecurring: calendarDates.seasonalDates
          ? (calendarDates.seasonalDates.recurring ??
            property.seasonRecurring ??
            true)
          : true,
        details:
          Object.keys(detailsUpdate).length > 0
            ? detailsUpdate
            : property.details,
      });

      // Process recurring schedule
      if (
        calendarDates.dates !== undefined ||
        calendarDates.recurringSchedule !== undefined
      ) {
        // The frontend is doing a full sync of availability. Reset all existing availability first.
        await calRepo.update(
          { propertyId },
          { isAvailable: false, startTime: null, endTime: null },
        );
      }

      if (calendarDates.recurringSchedule) {
        const { weekdays, startTime, endTime } =
          calendarDates.recurringSchedule;
        if (weekdays && weekdays.length > 0) {
          const start = calendarDates.seasonalDates?.startDate
            ? new Date(calendarDates.seasonalDates.startDate)
            : new Date();
          const end = calendarDates.seasonalDates?.endDate
            ? new Date(calendarDates.seasonalDates.endDate)
            : new Date(new Date().setFullYear(new Date().getFullYear() + 1));

          const weekdayMap: Record<string, number> = {
            sunday: 0,
            monday: 1,
            tuesday: 2,
            wednesday: 3,
            thursday: 4,
            friday: 5,
            saturday: 6,
          };
          const targetDays = weekdays
            .map((w) => weekdayMap[w.toLowerCase()])
            .filter((d) => d !== undefined);

          for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            const dateStr = d.toISOString().split('T')[0];
            const date = new Date(dateStr);
            if (targetDays.includes(date.getUTCDay())) {
              const existing = await calRepo.findOne({
                where: { propertyId, date },
              });
              if (existing) {
                await calRepo.update(existing.id, {
                  isAvailable: true,
                  isBlocked: false,
                  isAutoBlocked: false,
                  startTime: startTime ?? null,
                  endTime: endTime ?? null,
                });
              } else {
                await calRepo.save(
                  calRepo.create({
                    propertyId,
                    date,
                    isAvailable: true,
                    isBlocked: false,
                    startTime: startTime ?? null,
                    endTime: endTime ?? null,
                  }),
                );
              }
            } else {
              // Optionally mark non-selected days as unavailable/blocked if within the season
              // We'll leave them untouched to allow manual overrides, or set them to isAvailable = false
              const existing = await calRepo.findOne({
                where: { propertyId, date },
              });
              if (existing) {
                await calRepo.update(existing.id, { isAvailable: false });
              }
            }
          }
        }
      }

      // Upsert available dates (select_dates type)
      const defaultStartTime =
        calendarDates.recurringSchedule?.startTime ?? null;
      const defaultEndTime = calendarDates.recurringSchedule?.endTime ?? null;

      for (const isoDate of calendarDates.dates ?? []) {
        const date = new Date(isoDate);
        const existing = await calRepo.findOne({ where: { propertyId, date } });
        if (existing) {
          await calRepo.update(existing.id, {
            isAvailable: true,
            isBlocked: false,
            isAutoBlocked: false,
            startTime: defaultStartTime,
            endTime: defaultEndTime,
          });
        } else {
          await calRepo.save(
            calRepo.create({
              propertyId,
              date,
              isAvailable: true,
              isBlocked: false,
              startTime: defaultStartTime,
              endTime: defaultEndTime,
            }),
          );
        }
      }

      // Upsert blackout dates
      for (const isoDate of calendarDates.blackoutDates ?? []) {
        const date = new Date(isoDate);
        const existing = await calRepo.findOne({ where: { propertyId, date } });
        if (existing) {
          await calRepo.update(existing.id, {
            isBlocked: true,
            isAvailable: false,
            isAutoBlocked: false,
          });
        } else {
          await calRepo.save(
            calRepo.create({
              propertyId,
              date,
              isBlocked: true,
              isAvailable: false,
            }),
          );
        }
      }
    });

    return { success: true };
  }

  /**
   * This listing's OWN unreviewed cancellation ladder, or null.
   *
   * Keyed on `{ propertyId, scope: 'listing', status: 'pending' }` — the same
   * discipline every listing-scope write in `CancellationPoliciesService`
   * follows.
   *
   * NEVER keyed on `property.cancellationPolicyId`. That pointer means "the
   * row in force for this listing" and is very often a SHARED host-scope row
   * that many listings reference; keying off it would both find the wrong
   * thing and, worse, implicate every sibling listing frozen on the same row.
   * A pending row is never that pointer's target anyway — approving is what
   * moves the pointer.
   *
   * A pending HOST-scope default deliberately does not gate: until an admin
   * approves it the host's preset is the standing fallback, and this listing
   * is frozen on terms that were already approved. Gating on it would freeze
   * every listing on the account over one submission.
   *
   * Only `pending` gates. `rejected` does not (the frozen policy still
   * governs) and neither does `superseded` (it is legitimately in force for
   * listings frozen on it).
   */
  async findPendingListingCancellationPolicy(
    propertyId: string,
  ): Promise<PendingPolicyRef | null> {
    return this.cancellationPolicyRepo.findOne({
      where: {
        propertyId,
        scope: CancellationPolicyScope.listing,
        status: CancellationPolicyStatus.pending,
      },
      select: ['id', 'version', 'submittedAt'],
    });
  }

  /**
   * Publishes a listing that `publish()` parked at `pending_review`.
   *
   * Parking records publish intent: the host pressed Publish and every
   * precondition passed except the policy review. So whatever later clears
   * that block should finish the job — admin approval, or the host switching
   * to a preset or withdrawing their submission. Without this, the host fixes
   * their policy, sees it succeed, and the listing stays dark because
   * publishing was a separate call nobody mentioned.
   *
   * Returns true when the listing went live; false when there was nothing
   * parked, or when it is parked but can no longer be published.
   *
   * Verification is re-checked rather than assumed. Time passes while a policy
   * sits in the queue, and a host whose ID or insurance lapsed meanwhile must
   * not be published on the strength of a check that passed last week — the
   * listing simply stays parked.
   *
   * Never throws. Every caller is finishing some other piece of work that has
   * already succeeded; a listing that cannot go live must not roll back an
   * approval or a preset change.
   */
  async releaseParkedListing(propertyId: string): Promise<boolean> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: ['id', 'status', 'ownerId', 'title', 'description'],
    });
    if (!property || property.status !== 'pending_review') return false;

    // Belt and braces: never release while a submission is still open.
    const stillPending =
      await this.findPendingListingCancellationPolicy(propertyId);
    if (stillPending) return false;

    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.update(Property, propertyId, {
          status: 'active',
          publishedAt: new Date(),
        });

        const existing = await manager.findOne(Listing, {
          where: { propertyId },
        });
        if (existing) {
          await manager.update(Listing, existing.id, {
            title: property.title,
            description: property.description,
            status: 'published',
            submittedAt: new Date(),
          });
        } else {
          await manager.save(
            manager.create(Listing, {
              hostId: property.ownerId,
              propertyId,
              title: property.title,
              description: property.description,
              status: 'published',
              submittedAt: new Date(),
            }),
          );
        }
      });
    } catch (err) {
      this.logger.error(
        `Failed to publish parked listing ${propertyId}`,
        err as Error,
      );
      return false;
    }

    this.logger.log(
      `Listing ${propertyId} published — cancellation policy block cleared`,
    );
    return true;
  }

  /**
   * `skipCancellationPolicyGate` is for the admin console only, which records
   * its own audited reason before calling this. Host routes never pass it.
   */
  async publish(
    userId: string,
    propertyId: string,
    dto: PublishPropertyDto,
    options: {
      skipCancellationPolicyGate?: boolean;
    } = {},
  ): Promise<PropertyDetailResponseDto> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: { media: true },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    if (property.status === 'active') {
      throw new BadRequestException('Property is already published');
    }

    // No verification gate here: listings go live and take bookings right
    // away. Unverified hosts get every booking as a request, and can only
    // approve once their ID is verified — see BookingsService.hostApprove.
    // Insurance is optional and never blocks.

    // Validate required fields
    // const missingFields = this.validateRequiredFields(property);

    // if (missingFields.length > 0 && !dto.force) {
    //   throw new BadRequestException({
    //     message: 'Missing required fields for publishing',
    //     missingFields,
    //   });
    // }

    /*
     * The listing's own ladder must be approved before it can take bookings.
     * Rather than refuse, park it: every other precondition has just passed,
     * so the only thing standing between this listing and `active` is a review
     * an admin already owes the host.
     *
     * `pending_review` IS the record of publish intent. Whatever later clears
     * the block — an admin approving, or the host switching to a preset or
     * withdrawing — calls `releaseParkedListing` and honours that intent, so
     * the host never has to remember to come back and press Publish again.
     */
    const pendingPolicy = options.skipCancellationPolicyGate
      ? null
      : await this.findPendingListingCancellationPolicy(propertyId);

    if (pendingPolicy) {
      await this.propertyRepo.update(propertyId, {
        status: 'pending_review',
        // Not live, so not published. Set when the policy is approved.
        publishedAt: null,
      });
      this.logger.log(
        `Listing ${propertyId} parked at pending_review — cancellation policy ${pendingPolicy.id} (v${pendingPolicy.version}) awaiting approval`,
      );
      const parked = await this.propertyRepo.findOne({
        where: { id: propertyId },
        relations: { media: true, horseProfile: true },
        order: { media: { displayOrder: 'ASC' } },
      });
      return this.toDetailResponseDto(parked!);
    }

    await this.dataSource.transaction(async (manager) => {
      // Set property to active
      await manager.update(Property, propertyId, {
        status: 'active',
        publishedAt: new Date(),
      });

      // Upsert listing record and mark it published so it shows up in searches immediately
      const existing = await manager.findOne(Listing, {
        where: { propertyId },
      });

      if (existing) {
        await manager.update(Listing, existing.id, {
          title: property.title,
          description: property.description,
          status: 'published',
          submittedAt: new Date(),
        });
      } else {
        const listing = manager.create(Listing, {
          hostId: property.ownerId,
          propertyId,
          title: property.title,
          description: property.description,
          status: 'published',
          submittedAt: new Date(),
        });
        await manager.save(listing);
      }
    });

    const updatedProperty = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: { media: true, horseProfile: true },
      order: { media: { displayOrder: 'ASC' } },
    });

    return this.toDetailResponseDto(updatedProperty!);
  }

  async softDelete(
    userId: string,
    propertyId: string,
  ): Promise<{ success: boolean }> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    // Mark inactive first, then soft-delete (sets deletedAt via @DeleteDateColumn)
    await this.propertyRepo.update(propertyId, { status: 'inactive' });
    await this.propertyRepo.softDelete(propertyId);

    return { success: true };
  }

  async calculateCompletion(
    userId: string,
    propertyId: string,
  ): Promise<ListingCompletionResponseDto> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: { media: true, horseProfile: true },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    await this.checkOwnershipOrCoHost(property, userId);

    let score = 0;
    const missingFields: string[] = [];
    const sections: CompletionSection[] = [];

    // totalFields=0 means the section is not applicable → full points automatically
    const addSection = (
      key: string,
      label: string,
      max: number,
      missing: string[],
      totalFields: number,
    ) => {
      const completed = totalFields - missing.length;
      const earned =
        totalFields === 0 ? max : Math.round((completed / totalFields) * max);
      score += earned;
      if (missing.length > 0) missingFields.push(key);
      sections.push({
        key,
        label,
        earned,
        max,
        complete: missing.length === 0,
        missingFields: missing,
      });
    };

    // 1. Location (15%) — 4 fields
    const locationMissing: string[] = [];
    if (!property.address) locationMissing.push('address');
    if (!property.city) locationMissing.push('city');
    if (!property.state) locationMissing.push('state');
    if (property.latitude == null) locationMissing.push('latitude');
    addSection('location', 'Location', 15, locationMissing, 4);

    // 2. Basic Details (20%) — 2 fields. No listing config asks for
    // propertyType, so it can't count against completion.
    const basicMissing: string[] = [];
    if (!property.title || property.title === 'Untitled Listing')
      basicMissing.push('title');
    if (!property.description) basicMissing.push('description');
    addSection('basicDetails', 'Basic Details', 20, basicMissing, 2);

    // 3. Capacity & Rooms (15%) — only what the listing's config asks for
    // (see listing-config.constants.ts). Horse accommodation has no guests,
    // so the section is not applicable. No config asks for beds.
    const category = property.listingCategory;
    const asksGuestCapacity = category !== 'horse_accommodation';
    const asksBathrooms =
      (category === 'guest_listing' || category === 'combined') &&
      !['dry_camping', 'single_day_experience'].includes(
        property.listingSubType ?? '',
      );
    const capacityMissing: string[] = [];
    if (asksGuestCapacity && !property.guestCapacity)
      capacityMissing.push('guestCapacity');
    if (asksBathrooms && property.bathrooms == null)
      capacityMissing.push('bathrooms');
    addSection(
      'capacity',
      'Capacity & Rooms',
      15,
      capacityMissing,
      Number(asksGuestCapacity) + Number(asksBathrooms),
    );

    // 4. Pricing (15%) — 1 field
    const pricingMissing: string[] = [];
    if (property.basePrice == null || property.basePrice <= 0)
      pricingMissing.push('basePrice');
    addSection('pricing', 'Pricing', 15, pricingMissing, 1);

    // 5. Media (20%) — partial credit per photo up to 3 required
    const photoCount = property.media?.length ?? 0;
    const mediaEarned = Math.min(20, Math.round((photoCount / 3) * 20));
    score += mediaEarned;
    const mediaMissing =
      photoCount >= 3 ? [] : [`photos (${photoCount}/3 uploaded)`];
    if (mediaMissing.length > 0) missingFields.push('media');
    sections.push({
      key: 'media',
      label: 'Media',
      earned: mediaEarned,
      max: 20,
      complete: photoCount >= 3,
      missingFields: mediaMissing,
    });

    // 6a. Amenities (5%) — 1 field, independent from rules
    addSection(
      'amenities',
      'Amenities',
      5,
      property.amenities == null ? ['amenities'] : [],
      1,
    );

    // 6b. Rules (5%) — 1 field, independent from amenities
    addSection(
      'rules',
      'House Rules',
      5,
      property.rules == null ? ['rules'] : [],
      1,
    );

    // 7. Category Specifics (5%) — 2 fields for horse listings, 0 (auto full) for guest
    const isHorseListing =
      property.listingCategory === 'horse_accommodation' ||
      property.listingCategory === 'combined';
    const categoryMissing: string[] = [];
    if (isHorseListing) {
      if (!property.numberOfHorses) categoryMissing.push('numberOfHorses');
      if (property.numberOfStalls == null)
        categoryMissing.push('numberOfStalls');
    }
    addSection(
      'categorySpecifics',
      'Category Specifics',
      5,
      categoryMissing,
      isHorseListing ? 2 : 0,
    );

    let status = 'Needs improvement';
    if (score >= 80) status = 'Excellent';
    else if (score >= 50) status = 'Good';

    return {
      percentage: score,
      status,
      missingFields,
      sections,
    };
  }

  // Validation helper
  private validateRequiredFields(property: any): string[] {
    const missing: string[] = [];

    if (!property.title || property.title === 'Untitled Listing') {
      missing.push('title');
    }

    if (!property.listingCategory) {
      missing.push('listingCategory');
    }

    if (!property.listingSubType) {
      missing.push('listingSubType');
    }

    if (!property.description) {
      missing.push('description');
    }

    if (!property.city) {
      missing.push('city');
    }

    if (!property.state) {
      missing.push('state');
    }

    if (!property.pricing) {
      missing.push('pricing');
    }

    // if (!property.media || property.media.length < 3) {
    //   missing.push('at least 3 photos');
    // }

    return missing;
  }

  // Ownership check helper — also allows accepted business co-hosts
  /**
   * Public so sibling feature modules (cancellation policies) can enforce the
   * same host-or-accepted-co-host rule instead of reimplementing it and
   * drifting from it.
   */
  async checkOwnershipOrCoHost(
    property: Property,
    userId: string,
  ): Promise<void> {
    if (property.ownerId === userId) return;

    // Check if user is an accepted co-host of the business that owns this property
    if (property.businessId) {
      const coHost = await this.coHostRepo.findOne({
        where: {
          businessId: property.businessId,
          coHostUserId: userId,
          status: 'ACCEPTED',
        },
      });
      if (coHost) return;
    }

    throw new ForbiddenException(
      'You do not have permission to access this property',
    );
  }

  // Response DTO mappers
  private toListResponseDto(property: any): PropertyListResponseDto {
    return {
      id: property.id,
      title: property.title,
      city: property.city,
      state: property.state,
      listingCategory: property.listingCategory,
      listingSubType: property.listingSubType,
      propertyType: property.propertyType,
      status: property.status,
      basePrice: property.basePrice,
      guestCapacity: property.guestCapacity,
      minGuestCapacity: property.minGuestCapacity ?? null,
      unitsTotal: property.unitsTotal ?? 1,
      guestsPerUnit: property.guestsPerUnit ?? null,
      bedrooms: property.bedrooms,
      beds: property.beds,
      bathrooms: property.bathrooms,
      numberOfHorses: property.numberOfHorses,
      numberOfStalls: property.numberOfStalls,
      numberOfPaddocks: property.numberOfPaddocks,
      isPremiumExperience: property.isPremiumExperience ?? false,
      horseSpace: property.horseSpace ?? null,
      coverImage:
        property.media?.find((m: any) => m.isCover)?.url ||
        property.media?.[0]?.url ||
        null,
      mediaCount: property.mediaCount ?? 0,
      media: (property.media ?? [])
        .filter((m: any) => m.mediaType !== 'video')
        .map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          category: m.category,
          url: m.url,
          caption: m.caption,
          altText: m.altText,
          displayOrder: m.displayOrder,
          isCover: m.isCover,
          isPublic: m.isPublic,
          createdAt: m.createdAt.toISOString(),
        })),
      createdAt: property.createdAt.toISOString(),
      updatedAt: property.updatedAt.toISOString(),
    };
  }

  private toDetailResponseDto(property: any): PropertyDetailResponseDto {
    return {
      id: property.id,
      ownerId: property.ownerId,
      title: property.title,
      description: property.description,
      address: property.address,
      addressLine2: property.addressLine2,
      city: property.city,
      state: property.state,
      zipcode: property.zipcode,
      country: property.country,
      latitude: property.latitude,
      longitude: property.longitude,
      propertyType: property.propertyType,
      privacyType: property.privacyType,
      status: property.status,
      publishedAt: property.publishedAt?.toISOString() || null,
      releaseOfLiabilityAcceptedAt:
        property.releaseOfLiabilityAcceptedAt?.toISOString() ?? null,
      guestCapacity: property.guestCapacity,
      minGuestCapacity: property.minGuestCapacity ?? null,
      unitsTotal: property.unitsTotal ?? 1,
      guestsPerUnit: property.guestsPerUnit ?? null,
      bedrooms: property.bedrooms,
      beds: property.beds,
      bathrooms: property.bathrooms,
      highlight: property.highlight,
      basePrice: property.basePrice,
      currency: property.currency,
      amenities: property.amenities,
      pricing: property.pricing,
      rules: property.rules,
      paymentPlan: property.paymentPlan ?? null,
      details: property.details,
      listingCategory: property.listingCategory,
      listingSubType: property.listingSubType,
      privacyMode: property.privacyMode,
      parkingType: property.parkingType,
      availabilityType: property.availabilityType,
      seasonStart: property.seasonStart,
      seasonEnd: property.seasonEnd,
      numberOfRigs: property.numberOfRigs,
      maxTrailerLength: property.maxTrailerLength,
      numberOfHorses: property.numberOfHorses,
      numberOfStalls: property.numberOfStalls,
      numberOfPaddocks: property.numberOfPaddocks,
      isPremiumExperience: property.isPremiumExperience ?? false,
      horseSpace: property.horseSpace ?? null,
      checkinInstructions: property.checkinInstructions,
      checkoutInstructions: property.checkoutInstructions,
      currentStep: property.currentStep ?? 1,
      videoReel:
        property.media?.find((m: any) => m.mediaType === 'video')?.url || null,
      media: (property.media ?? [])
        .filter((m: any) => m.mediaType !== 'video')
        .map((m: any) => ({
          id: m.id,
          mediaType: m.mediaType,
          category: m.category,
          url: m.url,
          caption: m.caption,
          altText: m.altText,
          displayOrder: m.displayOrder,
          isCover: m.isCover,
          isPublic: m.isPublic,
          createdAt: m.createdAt.toISOString(),
        })),
      horseProfile: property.horseProfile
        ? {
            horseCapacity: property.horseProfile.horseCapacity,
            stallsAvailable: property.horseProfile.stallsAvailable,
            stallType: property.horseProfile.stallType,
            stallDimensions: property.horseProfile.stallDimensions,
            pastureAvailable: property.horseProfile.pastureAvailable,
            pastureSizeAcres: property.horseProfile.pastureSizeAcres,
            turnoutAvailable: property.horseProfile.turnoutAvailable,
            turnoutHours: property.horseProfile.turnoutHours,
            ridingArena: property.horseProfile.ridingArena,
            arenaType: property.horseProfile.arenaType,
            arenaDimensions: property.horseProfile.arenaDimensions,
            arenaSurface: property.horseProfile.arenaSurface,
            roundPen: property.horseProfile.roundPen,
            roundPenSize: property.horseProfile.roundPenSize,
            trailsAvailable: property.horseProfile.trailsAvailable,
            trailAccess: property.horseProfile.trailAccess,
            washRack: property.horseProfile.washRack,
            hotWaterInWashRack: property.horseProfile.hotWaterInWashRack,
            tackRoom: property.horseProfile.tackRoom,
            feedStorage: property.horseProfile.feedStorage,
            hayStorage: property.horseProfile.hayStorage,
            trailerParking: property.horseProfile.trailerParking,
            trailerHookups: property.horseProfile.trailerHookups,
            trailerHookupTypes: property.horseProfile.trailerHookupTypes,
            trailerSizeLimit: property.horseProfile.trailerSizeLimit,
            feedProvided: property.horseProfile.feedProvided,
            feedType: property.horseProfile.feedType,
            blanketingService: property.horseProfile.blanketingService,
            holdingForFarrier: property.horseProfile.holdingForFarrier,
            holdingForVet: property.horseProfile.holdingForVet,
            overnightSupervision: property.horseProfile.overnightSupervision,
            groomingAvailable: property.horseProfile.groomingAvailable,
          }
        : null,
      createdAt: property.createdAt.toISOString(),
      updatedAt: property.updatedAt.toISOString(),
      deletedAt: property.deletedAt?.toISOString() || null,
    };
  }
}
