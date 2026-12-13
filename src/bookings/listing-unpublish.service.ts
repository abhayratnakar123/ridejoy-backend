import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import {
  Booking,
  BookingStatus,
  PaymentStatus,
} from './entities/booking.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { Listing } from '../listings/entities/listing.entity';
import { PropertiesService } from '../modules/properties/properties.service';
import { User } from '../users/entities/user.entity';
import { BookingsService } from './bookings.service';
import { latestCurrentDate } from '../utils/stay-dates.util';
import { resolveDisplayName } from '../utils/display-name.util';
import {
  UnpublishBookingRefDto,
  UnpublishPreviewDto,
  UnpublishResultDto,
} from './dto/listing-unpublish.dto';

/** Bookings that still hold a claim on the listing. */
const OPEN_STATUSES: BookingStatus[] = [
  BookingStatus.pending,
  BookingStatus.awaiting_host,
  BookingStatus.confirmed,
];

/**
 * `inactive` is accepted so a call that failed partway (a Stripe error on one
 * booking) can be retried: the listing is already down, the sweep runs again.
 * `suspended` is an admin decision and `draft` never took bookings.
 */
const UNPUBLISHABLE_STATUSES = ['active', 'pending_review', 'inactive'];

const DEFAULT_REASON = 'The host has unpublished this listing';

interface Sorted {
  toCancel: Booking[];
  inProgress: Booking[];
  heldInCheckout: Booking[];
}

/**
 * A host taking their own listing down. The listing leaves search at once;
 * every future stay and open request is cancelled with a full refund through
 * `BookingsService.hostCancel`, the same path as a host cancelling one booking
 * by hand, so refunds, calendar release and guest emails all behave the same.
 *
 * A stay already under way is never touched — the guest finishes it and the
 * completion cron closes it out as usual. Nothing has to "take effect later":
 * the listing is hidden now, and the only booking left is the one in progress.
 *
 * Lives in BookingsModule rather than PropertiesModule because it needs
 * BookingsService, and PropertiesModule is upstream of BookingsModule (via
 * CancellationPoliciesModule) — importing the other way would be a cycle.
 */
@Injectable()
export class ListingUnpublishService {
  private readonly logger = new Logger(ListingUnpublishService.name);

  constructor(
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly propertiesService: PropertiesService,
    private readonly bookingsService: BookingsService,
  ) {}

  /** What `unpublish` would do, for the host's confirmation dialog. */
  async preview(
    userId: string,
    propertyId: string,
  ): Promise<UnpublishPreviewDto> {
    const property = await this.requireUnpublishable(userId, propertyId);
    const sorted = this.sort(await this.openBookings(property.id));
    const toRef = await this.refBuilder(sorted);
    return {
      propertyId: property.id,
      toCancel: sorted.toCancel.map(toRef),
      refundTotalCents: sorted.toCancel.reduce(
        (sum, b) => sum + refundOf(b),
        0,
      ),
      inProgress: sorted.inProgress.map(toRef),
      heldInCheckout: sorted.heldInCheckout.map(toRef),
    };
  }

  async unpublish(
    userId: string,
    propertyId: string,
    reason?: string,
  ): Promise<UnpublishResultDto> {
    await this.requireUnpublishable(userId, propertyId);

    /*
     * Take the listing down first, under the same row lock `initiateBooking`
     * and cart checkout take. A booking that was mid-creation commits before
     * this lock is granted and is caught by the sweep below; one that starts
     * after sees `inactive` and is refused. Either way nothing slips between
     * the takedown and the sweep.
     */
    await this.dataSource.transaction(async (manager) => {
      const locked = await manager
        .getRepository(Property)
        .createQueryBuilder('property')
        .setLock('pessimistic_write')
        .where('property.id = :id', { id: propertyId })
        .getOne();
      if (!locked || !UNPUBLISHABLE_STATUSES.includes(locked.status)) {
        throw new BadRequestException('This listing is not published');
      }
      await manager.update(Property, propertyId, { status: 'inactive' });
      await manager.update(Listing, { propertyId }, { status: 'unpublished' });
    });

    // Refunds go to Stripe one booking at a time and each `hostCancel` holds
    // its own booking lock, so the sweep runs outside the takedown transaction.
    const sorted = this.sort(await this.openBookings(propertyId));
    const toRef = await this.refBuilder(sorted);
    const result: UnpublishResultDto = {
      propertyId,
      propertyStatus: 'inactive',
      cancelled: [],
      failed: [],
      inProgress: sorted.inProgress.map(toRef),
      heldInCheckout: sorted.heldInCheckout.map(toRef),
    };

    for (const booking of sorted.toCancel) {
      try {
        const updated = await this.bookingsService.hostCancel(
          userId,
          booking.id,
          reason?.trim() || DEFAULT_REASON,
        );
        result.cancelled.push({
          bookingId: booking.id,
          status: updated.status,
          refundAmountCents: updated.refundAmountCents ?? 0,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `Unpublish of ${propertyId}: could not cancel booking ${booking.id} — ${message}`,
        );
        result.failed.push({ bookingId: booking.id, message });
      }
    }

    this.logger.log(
      `Listing ${propertyId} unpublished by ${userId} — ${result.cancelled.length} cancelled, ` +
        `${result.failed.length} failed, ${result.inProgress.length} in progress kept, ` +
        `${result.heldInCheckout.length} cart hold(s) left to lapse`,
    );
    return result;
  }

  /**
   * Pause without cancelling anything: the listing leaves search and stops
   * taking new bookings, while every booking already on the calendar (and any
   * request still waiting on the host) goes ahead as normal. Republish with
   * the usual publish call.
   */
  async pauseKeepBookings(
    userId: string,
    propertyId: string,
  ): Promise<UnpublishResultDto> {
    await this.requireUnpublishable(userId, propertyId);
    // Same lock as `unpublish` and `initiateBooking`: a booking mid-creation
    // either commits first (and is simply kept) or sees `inactive` and stops.
    await this.dataSource.transaction(async (manager) => {
      const locked = await manager
        .getRepository(Property)
        .createQueryBuilder('property')
        .setLock('pessimistic_write')
        .where('property.id = :id', { id: propertyId })
        .getOne();
      if (!locked || !UNPUBLISHABLE_STATUSES.includes(locked.status)) {
        throw new BadRequestException('This listing is not published');
      }
      await manager.update(Property, propertyId, { status: 'inactive' });
      await manager.update(Listing, { propertyId }, { status: 'unpublished' });
    });
    const sorted = this.sort(await this.openBookings(propertyId));
    const toRef = await this.refBuilder(sorted);
    this.logger.log(
      `Listing ${propertyId} paused by ${userId}, keeping ${sorted.toCancel.length} upcoming ` +
        `and ${sorted.inProgress.length} in-progress booking(s)`,
    );
    return {
      propertyId,
      propertyStatus: 'inactive',
      cancelled: [],
      failed: [],
      // Everything open is kept: upcoming stays and in-progress alike.
      inProgress: [...sorted.inProgress, ...sorted.toCancel].map(toRef),
      heldInCheckout: sorted.heldInCheckout.map(toRef),
    };
  }

  private async requireUnpublishable(
    userId: string,
    propertyId: string,
  ): Promise<Property> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    await this.propertiesService.checkOwnershipOrCoHost(property, userId);
    if (!UNPUBLISHABLE_STATUSES.includes(property.status)) {
      throw new BadRequestException('This listing is not published');
    }
    return property;
  }

  private openBookings(propertyId: string): Promise<Booking[]> {
    return this.bookingRepo.find({
      where: { propertyId, status: In(OPEN_STATUSES) },
      order: { checkInDate: 'ASC' },
    });
  }

  /**
   * A confirmed stay counts as in progress once its check-in is "today"
   * anywhere — see `latestCurrentDate`. That errs toward keeping a stay that
   * starts tomorrow for the host; the host can still cancel it by hand, but a
   * guest already on site can never be cancelled by this.
   *
   * Unconfirmed requests and holds are not stays, so they are cancelled
   * whatever their dates — except a cart item still on its payment hold, which
   * `hostCancel` refuses (the cart shares one PaymentIntent across listings).
   */
  private sort(bookings: Booking[]): Sorted {
    const cutoff = latestCurrentDate();
    const sorted: Sorted = { toCancel: [], inProgress: [], heldInCheckout: [] };
    for (const b of bookings) {
      if (
        b.status === BookingStatus.confirmed &&
        b.checkInDate &&
        String(b.checkInDate).slice(0, 10) <= cutoff
      ) {
        sorted.inProgress.push(b);
      } else if (b.bookingGroupId && b.status === BookingStatus.pending) {
        sorted.heldInCheckout.push(b);
      } else {
        sorted.toCancel.push(b);
      }
    }
    return sorted;
  }

  /** Looks the guests up once, then maps each booking to a dialog row. */
  private async refBuilder(
    sorted: Sorted,
  ): Promise<(b: Booking) => UnpublishBookingRefDto> {
    const all = [
      ...sorted.toCancel,
      ...sorted.inProgress,
      ...sorted.heldInCheckout,
    ];
    const travelerIds = [...new Set(all.map((b) => b.travelerId))];
    const users = travelerIds.length
      ? await this.userRepo.findBy({ id: In(travelerIds) })
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));

    return (b) => {
      const user = userById.get(b.travelerId);
      return {
        bookingId: b.id,
        checkInDate: b.checkInDate,
        checkOutDate: b.checkOutDate,
        isDayUse: b.isDayUse,
        status: b.status,
        paymentStatus: b.paymentStatus,
        guest: user
          ? {
              id: user.id,
              name: resolveDisplayName(user),
              photoUrl: user.profilePhotoUrl,
            }
          : null,
        guestCount: b.guestCount,
        horseCount: b.horseCount,
        totalCents: b.totalCents,
        refundCents: refundOf(b),
        currency: b.currency,
      };
    };
  }
}

/** Host cancellation refunds a paid booking in full; an unpaid one owes nothing. */
function refundOf(b: Booking): number {
  return b.paymentStatus === PaymentStatus.succeeded ? b.totalCents : 0;
}
