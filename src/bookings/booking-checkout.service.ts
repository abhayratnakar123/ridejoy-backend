import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  Booking,
  BookingStatus,
  BookingType,
  CancelledBy,
  PaymentStatus,
} from './entities/booking.entity';
import {
  BookingGroup,
  BookingGroupStatus,
} from './entities/booking-group.entity';
import { Property } from '../modules/properties/entities/property.entity';
import { Listing } from '../listings/entities/listing.entity';
import { StripeService } from '../services/stripe/stripe.service';
import { AvailabilityService } from '../availability/availability.service';
import {
  isCheckInInPast,
  normalizeStayRange,
} from '../utils/stay-dates.util';
import { hostResponseDeadline } from './host-response-window';
import {
  BookingsService,
  HOLD_WINDOW_MS,
  partyOf,
  PROCESSING_HOLD_MS,
  REDIRECT_GRACE_MS,
} from './bookings.service';
import {
  CreateBookingCheckoutDto,
  CreateBookingItemDto,
} from './dto/create-booking-checkout.dto';
import { BookingGroupResponseDto } from './dto/booking-group-response.dto';
import { BookingResponseDto } from './dto/booking-response.dto';

interface PreparedItem {
  item: CreateBookingItemDto;
  checkOutDate: string;
  nights: number;
  /** The traveler picked a single date; `checkOutDate` is the +1 storage form. */
  isDayUse: boolean;
  savedHorseIds: string[];
}

/**
 * Cart checkout: several listings from the same host, one Stripe payment.
 *
 * Each listing becomes an ordinary `bookings` row created by the same
 * `BookingsService.reserveBookingInTx` the single-booking flow uses, linked by
 * `booking_group_id`. This service owns only what the cart shares — the
 * PaymentIntent, the hold, and the all-or-nothing confirmation. Once paid,
 * every booking is managed (cancel, approve, decline, review) through the
 * existing per-booking endpoints.
 */
@Injectable()
export class BookingCheckoutService {
  private readonly logger = new Logger(BookingCheckoutService.name);
  private readonly currency: string;

  constructor(
    @InjectRepository(BookingGroup)
    private readonly groupRepo: Repository<BookingGroup>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    private readonly bookingsService: BookingsService,
    private readonly stripeService: StripeService,
    private readonly availabilityService: AvailabilityService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
  ) {
    this.currency = this.configService.get<string>('STRIPE_CURRENCY') ?? 'usd';
  }

  // ─── CREATE ─────────────────────────────────────────────────────────────────

  async checkout(
    travelerId: string,
    dto: CreateBookingCheckoutDto,
  ): Promise<BookingGroupResponseDto> {
    const propertyIds = dto.items.map((i) => i.propertyId);
    if (new Set(propertyIds).size !== propertyIds.length) {
      throw new BadRequestException(
        'Each listing can appear only once in a cart — use unitsCount to book more than one unit',
      );
    }

    // Per-item validation that needs no lock, so a bad date or horse fails
    // before any property row is locked.
    const prepared: PreparedItem[] = [];
    for (const item of dto.items) {
      const stay = normalizeStayRange(item.checkInDate, item.checkOutDate);
      if (!stay.ok) throw new BadRequestException(stay.reason);
      if (isCheckInInPast(item.checkInDate)) {
        throw new BadRequestException('Check-in date must be in the future');
      }
      prepared.push({
        item,
        checkOutDate: stay.checkOutDate,
        nights: stay.nights,
        isDayUse: stay.isDayUse,
        savedHorseIds: await this.bookingsService.resolveSavedHorseIds(
          travelerId,
          item,
        ),
      });
    }

    const { group, bookings, propertyById, supersededPaymentIntentIds } =
      await this.dataSource.transaction(async (manager) => {
        const groupRepo = manager.getRepository(BookingGroup);
        const bookingRepo = manager.getRepository(Booking);

        // 1. Lock every property (in id order — see lockProperties).
        const properties = await this.lockProperties(manager, propertyIds, {
          activeOnly: true,
        });
        const propertyById = new Map(properties.map((p) => [p.id, p]));
        const missing = propertyIds.find((id) => !propertyById.has(id));
        if (missing) {
          throw new NotFoundException(
            `Property ${missing} not found or not available`,
          );
        }

        // 2. One host per cart.
        const hostIds = new Set(properties.map((p) => p.ownerId));
        const hostId = properties[0].ownerId;
        if (hostIds.size !== 1 || !hostId) {
          throw new BadRequestException(
            'All listings in a cart must belong to the same host',
          );
        }

        // 3. Every listing must be published.
        const listings = await manager.getRepository(Listing).find({
          where: { propertyId: In(propertyIds), status: 'published' },
        });
        const listingByProperty = new Map<string, Listing>();
        for (const l of listings) {
          if (l.propertyId && !listingByProperty.has(l.propertyId)) {
            listingByProperty.set(l.propertyId, l);
          }
        }
        const unpublished = propertyIds.find(
          (id) => !listingByProperty.has(id),
        );
        if (unpublished) {
          throw new NotFoundException(
            `${propertyById.get(unpublished)!.title} is not published for booking`,
          );
        }

        for (const p of prepared) {
          const property = propertyById.get(p.item.propertyId)!;
          this.withListingName(property, () =>
            this.bookingsService.assertUnitsFit(property, p.item),
          );
        }

        const now = new Date();
        const holdExpiresAt = new Date(now.getTime() + HOLD_WINDOW_MS);

        // 4. SUPERSEDE the traveler's earlier unpaid checkouts, so a traveler
        // who edits their cart and checks out again never competes with their
        // own stale hold. A cart or booking whose payment is already in flight
        // (BNPL `processing`) is not abandoned and is left alone.
        const supersededPaymentIntentIds: string[] = [];

        const staleGroups = await groupRepo.find({
          where: { travelerId, hostId, status: BookingGroupStatus.pending },
        });
        for (const stale of staleGroups) {
          const inFlight = await bookingRepo.count({
            where: {
              bookingGroupId: stale.id,
              paymentStatus: PaymentStatus.processing,
            },
          });
          if (inFlight > 0) continue;
          await this.cancelPendingGroupRows(
            manager,
            stale.id,
            'Superseded by a new cart checkout by the same traveler',
          );
          if (stale.stripePaymentIntentId) {
            supersededPaymentIntentIds.push(stale.stripePaymentIntentId);
          }
        }

        const staleSingles = await bookingRepo
          .createQueryBuilder('b')
          .where('b.travelerId = :tid', { tid: travelerId })
          .andWhere('b.propertyId IN (:...pids)', { pids: propertyIds })
          .andWhere('b.status = :pending', { pending: BookingStatus.pending })
          .andWhere('b.paymentStatus = :unpaid', {
            unpaid: PaymentStatus.pending,
          })
          .andWhere('b.bookingGroupId IS NULL')
          .getMany();
        for (const single of staleSingles) {
          await bookingRepo.update(single.id, {
            status: BookingStatus.cancelled,
            cancelledAt: now,
            cancelledBy: CancelledBy.traveler,
            cancelReason: 'Superseded by a cart checkout by the same traveler',
            paymentStatus: PaymentStatus.failed,
            holdExpiresAt: null,
          });
          if (single.stripePaymentIntentId) {
            supersededPaymentIntentIds.push(single.stripePaymentIntentId);
          }
        }

        // 5. The group, then one booking per listing through the exact gates a
        // single booking passes. Listings are distinct properties, so one
        // item's capacity never depends on another's.
        const group = await groupRepo.save(
          groupRepo.create({
            travelerId,
            hostId,
            status: BookingGroupStatus.pending,
            totalCents: 0,
            currency: dto.currency.toLowerCase(),
            holdExpiresAt,
          }),
        );

        const bookings: Booking[] = [];
        for (const p of prepared) {
          const property = propertyById.get(p.item.propertyId)!;
          const booking = await this.withListingNameAsync(property, () =>
            this.bookingsService.reserveBookingInTx(manager, {
              travelerId,
              dto: p.item,
              currency: dto.currency,
              property,
              listing: listingByProperty.get(property.id)!,
              checkOutDate: p.checkOutDate,
              isDayUse: p.isDayUse,
              savedHorseIds: p.savedHorseIds,
              holdExpiresAt,
              bookingGroupId: group.id,
            }),
          );
          bookings.push(booking);
        }

        group.totalCents = bookings.reduce((sum, b) => sum + b.totalCents, 0);
        await groupRepo.update(group.id, { totalCents: group.totalCents });

        return { group, bookings, propertyById, supersededPaymentIntentIds };
      });

    // Void what was superseded, best-effort — the rows are already cancelled.
    for (const pi of supersededPaymentIntentIds) {
      try {
        await this.stripeService.cancelPaymentIntent(pi);
      } catch (err: any) {
        this.logger.warn(
          `Could not void superseded PaymentIntent ${pi}: ${err.message}`,
        );
      }
    }

    // ONE PaymentIntent for the whole cart. Pay-later stays off unless every
    // listing is instant: a request listing can be declined after the charge,
    // and unwinding part of a BNPL loan is async and non-cancellable.
    const shipping = await this.bookingsService.resolveShipping(
      travelerId,
      dto.shippingAddress,
    );
    try {
      const { id: paymentIntentId, clientSecret } =
        await this.stripeService.createPaymentIntent(
          group.totalCents,
          this.currency,
          {
            bookingGroupId: group.id,
            travelerId,
            hostId: group.hostId,
            bookingCount: String(bookings.length),
          },
          {
            allowRedirects: bookings.every(
              (b) => b.bookingType === BookingType.instant,
            ),
            shipping,
          },
        );

      await this.dataSource.transaction(async (m) => {
        await m.update(BookingGroup, group.id, {
          stripePaymentIntentId: paymentIntentId,
          stripeClientSecret: clientSecret,
        });
        // Children carry the PaymentIntent too, so the per-booking refund paths
        // (cancel, host cancel, decline) find the money to refund.
        await m.update(
          Booking,
          { bookingGroupId: group.id },
          { stripePaymentIntentId: paymentIntentId },
        );
      });
      group.stripePaymentIntentId = paymentIntentId;
      group.stripeClientSecret = clientSecret;
      for (const b of bookings) b.stripePaymentIntentId = paymentIntentId;
    } catch (err) {
      // Roll back the whole cart if Stripe fails (booking_horses cascade).
      await this.dataSource.transaction(async (m) => {
        await m.delete(Booking, { bookingGroupId: group.id });
        await m.delete(BookingGroup, group.id);
      });
      this.logger.error('Stripe PaymentIntent creation failed (cart)', err);
      throw new BadRequestException(
        'Payment service unavailable. Please try again.',
      );
    }

    this.logger.log(
      `Cart ${group.id} initiated by traveler ${travelerId}: ${bookings.length} listings, ${group.totalCents} cents`,
    );

    const propertyMap =
      await this.bookingsService.buildPropertyMap(propertyIds);
    return this.toGroupResponse(
      group,
      bookings.map((b, i) =>
        this.bookingsService.toResponseDto(
          b,
          {
            nights: prepared[i].nights,
            pricePerNight: this.bookingsService.getBaseRate(
              propertyById.get(b.propertyId!)!,
              partyOf(prepared[i].item),
            ),
          },
          propertyMap.get(b.propertyId!),
        ),
      ),
    );
  }

  // ─── READ ───────────────────────────────────────────────────────────────────

  async getGroup(
    travelerId: string,
    groupId: string,
  ): Promise<BookingGroupResponseDto> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) throw new NotFoundException('Cart checkout not found');
    if (group.travelerId !== travelerId) {
      throw new ForbiddenException('Not your cart checkout');
    }

    const bookings = await this.bookingRepo.find({
      where: { bookingGroupId: groupId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const propertyIds = [
      ...new Set(bookings.map((b) => b.propertyId).filter(Boolean) as string[]),
    ];
    const [propertyMap, horsesMap] = await Promise.all([
      this.bookingsService.buildPropertyMap(propertyIds),
      this.bookingsService.buildBookingHorsesMap(bookings),
    ]);

    return this.toGroupResponse(
      group,
      bookings.map((b) =>
        this.bookingsService.toResponseDto(
          b,
          undefined,
          propertyMap.get(b.propertyId!),
          undefined,
          undefined,
          undefined,
          horsesMap.get(b.id),
        ),
      ),
    );
  }

  // ─── RELEASE HOLD (traveler left the payment sheet) ─────────────────────────

  async releaseGroupHold(
    travelerId: string,
    groupId: string,
  ): Promise<{ released: boolean }> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) throw new NotFoundException('Cart checkout not found');
    if (group.travelerId !== travelerId) {
      throw new ForbiddenException('Not your cart checkout');
    }
    if (group.status !== BookingGroupStatus.pending) {
      return { released: false };
    }

    // Never void a payment that already went through — leave it for the
    // webhook/cron to confirm.
    if (group.stripePaymentIntentId) {
      try {
        const pi = await this.stripeService.retrievePaymentIntent(
          group.stripePaymentIntentId,
        );
        if (pi.status === 'succeeded' || pi.status === 'processing') {
          this.logger.warn(
            `Hold release for cart ${groupId} ignored — payment is ${pi.status}`,
          );
          return { released: false };
        }
        await this.stripeService.cancelPaymentIntent(
          group.stripePaymentIntentId,
        );
      } catch (err: any) {
        this.logger.warn(
          `Could not void PI on hold release for cart ${groupId}: ${err.message}`,
        );
      }
    }

    await this.dataSource.transaction((m) =>
      this.cancelPendingGroupRows(
        m,
        groupId,
        'Hold released — traveler left checkout',
      ),
    );
    this.logger.log(
      `Hold released for cart ${groupId} by traveler ${travelerId}`,
    );
    return { released: true };
  }

  // ─── CONFIRM (webhook / cron) ───────────────────────────────────────────────

  /**
   * The shared payment settled. All-or-nothing: every listing is re-checked
   * against capacity, and if any of them no longer fits the whole payment is
   * refunded and every booking cancelled. Otherwise instant listings are
   * confirmed and request listings move to `awaiting_host`.
   *
   * Idempotent: a re-delivered webhook for a paid cart does nothing.
   */
  async confirmGroup(
    groupId: string,
    paymentMethod?: string | null,
  ): Promise<void> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) {
      this.logger.warn(`Webhook: cart ${groupId} not found`);
      return;
    }
    if (
      group.status === BookingGroupStatus.paid ||
      group.status === BookingGroupStatus.disputed
    ) {
      return;
    }
    if (group.status === BookingGroupStatus.cancelled) {
      await this.refundLatePayment(group);
      return;
    }

    // Property ids never change after checkout, so they can be read before
    // taking locks — which lets properties be locked BEFORE the group row,
    // the same order checkout uses, so the two can never deadlock.
    const snapshot = await this.bookingRepo.find({
      where: { bookingGroupId: groupId },
      select: { id: true, propertyId: true },
    });
    const propertyIds = [
      ...new Set(
        snapshot.map((b) => b.propertyId).filter((id): id is string => !!id),
      ),
    ];

    type Outcome = 'confirmed' | 'lost_race' | 'not_pending';
    let outcome = 'not_pending' as Outcome;
    let children: Booking[] = [];

    await this.dataSource.transaction(async (mgr) => {
      const properties = await this.lockProperties(mgr, propertyIds, {
        activeOnly: false,
      });
      const propertyById = new Map(properties.map((p) => [p.id, p]));

      const locked = await mgr
        .getRepository(BookingGroup)
        .createQueryBuilder('g')
        .setLock('pessimistic_write')
        .where('g.id = :id', { id: groupId })
        .getOne();
      if (!locked || locked.status !== BookingGroupStatus.pending) return;

      children = await mgr
        .getRepository(Booking)
        .find({ where: { bookingGroupId: groupId } });

      // Re-validate every listing at confirm time, each excluding itself.
      for (const child of children) {
        if (
          child.status !== BookingStatus.pending ||
          !child.propertyId ||
          !child.checkInDate ||
          !child.checkOutDate
        ) {
          outcome = 'lost_race';
          return;
        }
        /*
         * Measured at the limits frozen on the booking, not its full size. A
         * child converted to a request at checkout exceeds the host's maximum
         * BY DESIGN — that overage is what the host is being asked to approve.
         * Re-checking it at face value here would fail every converted child,
         * and because this re-validation is all-or-nothing, it would refund the
         * entire cart and tell both parties the dates were taken, which is
         * false. `recheckRequestFor` clamps to the frozen limits so what is
         * still being tested is only the genuine lost race.
         */
        const capacity = await this.availabilityService.checkCapacity(
          AvailabilityService.capacityOf(
            propertyById.get(child.propertyId) ?? {},
          ),
          AvailabilityService.recheckRequestFor(child),
          mgr,
        );
        if (!capacity.ok) {
          this.logger.warn(
            `Cart ${groupId}: booking ${child.id} no longer fits (${capacity.reason})`,
          );
          outcome = 'lost_race';
          return;
        }
      }

      const now = new Date();
      for (const child of children) {
        const paid = {
          paymentStatus: PaymentStatus.succeeded,
          stripeClientSecret: null,
          holdExpiresAt: null,
          ...(paymentMethod ? { paymentMethod } : {}),
        };
        if (child.bookingType === BookingType.request) {
          // Same as a single request booking: payment makes it actionable for
          // the host, who approves or declines it on its own.
          child.hostResponseDeadline = hostResponseDeadline(
            now,
            child.checkInDate!,
          );
          await mgr.update(Booking, child.id, {
            ...paid,
            status: BookingStatus.awaiting_host,
            hostResponseDeadline: child.hostResponseDeadline,
          });
        } else {
          await mgr.update(Booking, child.id, {
            ...paid,
            status: BookingStatus.confirmed,
            confirmedAt: now,
            // Committed the moment it confirms — see Booking.hostCommitted.
            hostCommitted: true,
          });
        }
      }

      // Calendar sync reads the usage sum, so it runs after every child is
      // committed inside this transaction. Request bookings block dates on
      // host approval, as they do today.
      for (const child of children) {
        if (child.bookingType !== BookingType.request) {
          await this.bookingsService.syncCalendarForRange(
            child.propertyId!,
            child.checkInDate!,
            child.checkOutDate!,
            mgr,
          );
        }
      }

      await mgr.update(BookingGroup, groupId, {
        status: BookingGroupStatus.paid,
        stripeClientSecret: null,
        holdExpiresAt: null,
        ...(paymentMethod ? { paymentMethod } : {}),
      });
      outcome = 'confirmed';
    });

    if (outcome === 'not_pending') {
      // Lost a race with a release/supersede that committed first.
      const fresh = await this.groupRepo.findOne({ where: { id: groupId } });
      if (fresh?.status === BookingGroupStatus.cancelled) {
        await this.refundLatePayment(fresh);
      }
      return;
    }

    if (outcome === 'lost_race') {
      await this.refundWholeGroup(
        group,
        'A listing in this cart was booked by another traveler — payment auto-refunded',
        true,
      );
      return;
    }

    this.logger.log(
      `Cart ${groupId} paid — ${children.length} bookings committed`,
    );

    // Best-effort, per listing — the same notices a single booking sends.
    for (const child of children) {
      if (child.bookingType === BookingType.request) {
        await this.bookingsService.sendBookingRequestNotifications(child);
      } else {
        await this.bookingsService.sendBookingConfirmationNotifications(child);
      }
    }
  }

  // ─── PROCESSING / CANCELED (webhook) ────────────────────────────────────────

  /** BNPL accepted but not settled — mark it in flight and extend the hold. */
  async markGroupProcessing(
    groupId: string,
    paymentMethod?: string | null,
  ): Promise<void> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group) {
      this.logger.warn(`Webhook: cart ${groupId} not found (processing)`);
      return;
    }
    if (group.status !== BookingGroupStatus.pending) return;

    const holdExpiresAt = new Date(Date.now() + PROCESSING_HOLD_MS);
    await this.dataSource.transaction(async (m) => {
      await m.update(
        Booking,
        { bookingGroupId: groupId, paymentStatus: PaymentStatus.pending },
        {
          paymentStatus: PaymentStatus.processing,
          holdExpiresAt,
          ...(paymentMethod ? { paymentMethod } : {}),
        },
      );
      await m.update(BookingGroup, groupId, {
        holdExpiresAt,
        ...(paymentMethod ? { paymentMethod } : {}),
      });
    });
    this.logger.log(
      `Cart ${groupId} payment processing (${paymentMethod ?? 'unknown method'}) — hold extended`,
    );
  }

  /**
   * The PaymentIntent was canceled on Stripe's side. A `payment_failed` event
   * is deliberately NOT routed here: the traveler can retry another card on
   * the same PaymentIntent, and the hold/cron already covers a cart they walk
   * away from.
   */
  async cancelGroupForCanceledPayment(groupId: string): Promise<void> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group || group.status !== BookingGroupStatus.pending) return;
    await this.dataSource.transaction((m) =>
      this.cancelPendingGroupRows(m, groupId, 'Payment cancelled'),
    );
    this.logger.warn(`Cart ${groupId} cancelled — PaymentIntent canceled`);
  }

  /** A whole-cart refund bounced after Stripe accepted it. */
  async handleGroupRefundFailed(
    groupId: string,
    refundStatus: string,
  ): Promise<void> {
    const group = await this.groupRepo.findOne({ where: { id: groupId } });
    if (!group || group.status === BookingGroupStatus.disputed) return;

    await this.dataSource.transaction(async (m) => {
      await m.update(
        Booking,
        { bookingGroupId: groupId, paymentStatus: PaymentStatus.refunded },
        {
          status: BookingStatus.disputed,
          paymentStatus: PaymentStatus.succeeded,
          refundAmountCents: 0,
          cancelReason: `Cart refund ${refundStatus} after acceptance — needs manual review`,
        },
      );
      await m.update(BookingGroup, groupId, {
        status: BookingGroupStatus.disputed,
      });
    });
    this.logger.warn(
      `Cart ${groupId} flagged disputed — Stripe refund ${refundStatus}`,
    );
  }

  // ─── ABANDONED CARTS (cron) ─────────────────────────────────────────────────

  /**
   * Cart counterpart of `BookingsCronService.releaseAbandonedBookings`, which
   * skips cart bookings. Same rules, applied to the shared PaymentIntent.
   */
  @Cron('*/15 * * * *')
  async releaseAbandonedGroups(): Promise<void> {
    const now = new Date();
    const groups = await this.groupRepo
      .createQueryBuilder('g')
      .where('g.status = :pending', { pending: BookingGroupStatus.pending })
      .andWhere('g.holdExpiresAt < :now', { now })
      .getMany();
    if (groups.length === 0) return;

    this.logger.log(`Releasing ${groups.length} abandoned cart checkout(s)...`);

    for (const group of groups) {
      try {
        if (!group.stripePaymentIntentId) {
          await this.expireGroup(group.id);
          continue;
        }

        let pi: { status: string };
        try {
          pi = await this.stripeService.retrievePaymentIntent(
            group.stripePaymentIntentId,
          );
        } catch (err: any) {
          this.logger.warn(
            `Could not retrieve PI for cart ${group.id}: ${err.message} — skipping this round`,
          );
          continue;
        }

        switch (pi.status) {
          case 'succeeded':
            this.logger.warn(
              `Abandoned cart ${group.id} was actually paid — confirming instead of cancelling`,
            );
            await this.confirmGroup(group.id);
            break;

          case 'processing':
            break;

          case 'canceled':
            await this.expireGroup(group.id);
            break;

          case 'requires_action': {
            const holdRef = group.holdExpiresAt ?? group.createdAt;
            if (now.getTime() - holdRef.getTime() < REDIRECT_GRACE_MS) break;
            await this.voidAndExpireGroup(group);
            break;
          }

          default:
            await this.voidAndExpireGroup(group);
        }
      } catch (err: any) {
        this.logger.error(
          `Failed to release abandoned cart ${group.id}: ${err.message}`,
        );
      }
    }
  }

  // ─── INTERNALS ──────────────────────────────────────────────────────────────

  /**
   * Locks property rows FOR UPDATE in ascending id order. Every path that
   * locks more than one property goes through here, so two carts sharing
   * listings always queue instead of deadlocking.
   */
  private async lockProperties(
    manager: EntityManager,
    propertyIds: string[],
    opts: { activeOnly: boolean },
  ): Promise<Property[]> {
    if (propertyIds.length === 0) return [];
    const qb = manager
      .getRepository(Property)
      .createQueryBuilder('property')
      .setLock('pessimistic_write')
      .where('property.id IN (:...ids)', { ids: [...propertyIds].sort() })
      .orderBy('property.id', 'ASC');
    if (opts.activeOnly) {
      qb.andWhere('property.status = :status', { status: 'active' });
    }
    return qb.getMany();
  }

  /**
   * Cancels a still-pending cart and its still-pending bookings. Conditional on
   * `pending` so it is a no-op against a cart that was paid a moment earlier.
   */
  private async cancelPendingGroupRows(
    manager: EntityManager,
    groupId: string,
    reason: string,
  ): Promise<void> {
    const result = await manager.update(
      BookingGroup,
      { id: groupId, status: BookingGroupStatus.pending },
      {
        status: BookingGroupStatus.cancelled,
        holdExpiresAt: null,
        stripeClientSecret: null,
      },
    );
    if (!result.affected) return;
    await manager.update(
      Booking,
      { bookingGroupId: groupId, status: BookingStatus.pending },
      {
        status: BookingStatus.cancelled,
        cancelledAt: new Date(),
        cancelledBy: CancelledBy.traveler,
        cancelReason: reason,
        paymentStatus: PaymentStatus.failed,
        holdExpiresAt: null,
      },
    );
  }

  private async expireGroup(groupId: string): Promise<void> {
    await this.dataSource.transaction((m) =>
      this.cancelPendingGroupRows(
        m,
        groupId,
        'Payment not completed — booking expired',
      ),
    );
    this.logger.log(`Abandoned cart ${groupId} cancelled`);
  }

  private async voidAndExpireGroup(group: BookingGroup): Promise<void> {
    try {
      await this.stripeService.cancelPaymentIntent(
        group.stripePaymentIntentId!,
      );
    } catch (err: any) {
      this.logger.warn(
        `Could not cancel Stripe PI for cart ${group.id}: ${err.message}`,
      );
    }
    await this.expireGroup(group.id);
  }

  /**
   * Money arrived for a cart that was already cancelled (released, superseded
   * or expired, and the void didn't land in time). Refund it — unless it was
   * already refunded, which is what a re-delivered webhook would find.
   */
  private async refundLatePayment(group: BookingGroup): Promise<void> {
    const alreadySettled = await this.bookingRepo.count({
      where: {
        bookingGroupId: group.id,
        paymentStatus: In([
          PaymentStatus.refunded,
          PaymentStatus.partial_refund,
          PaymentStatus.succeeded,
        ]),
      },
    });
    if (alreadySettled > 0) return;

    this.logger.warn(
      `Cart ${group.id} was paid after being cancelled — refunding`,
    );
    await this.refundWholeGroup(
      group,
      'Cart was released or replaced before its payment completed — payment auto-refunded',
      false,
    );
  }

  /**
   * Full refund of the shared PaymentIntent and cancellation of every booking
   * in the cart. If the refund fails the cart is parked as `disputed` for
   * manual review rather than recording a refund that never happened — the
   * same rule as the single-booking conflict path.
   */
  private async refundWholeGroup(
    group: BookingGroup,
    reason: string,
    notify: boolean,
  ): Promise<void> {
    let refundFailed = false;
    if (group.stripePaymentIntentId) {
      try {
        await this.stripeService.refundPaymentIntent(
          group.stripePaymentIntentId,
          undefined,
          { bookingGroupId: group.id },
        );
      } catch (err) {
        this.logger.error(
          `Whole-cart refund failed for cart ${group.id} — needs manual review`,
          err,
        );
        refundFailed = true;
      }
    }

    const children = await this.bookingRepo.find({
      where: { bookingGroupId: group.id },
    });

    if (refundFailed) {
      await this.dataSource.transaction(async (m) => {
        await m.update(
          Booking,
          { bookingGroupId: group.id },
          {
            status: BookingStatus.disputed,
            paymentStatus: PaymentStatus.succeeded,
            refundAmountCents: 0,
            holdExpiresAt: null,
            stripeClientSecret: null,
            cancelReason: `${reason.split(' — ')[0]} — auto-refund failed, needs manual review`,
          },
        );
        await m.update(BookingGroup, group.id, {
          status: BookingGroupStatus.disputed,
          holdExpiresAt: null,
          stripeClientSecret: null,
        });
      });
      return;
    }

    const now = new Date();
    await this.dataSource.transaction(async (m) => {
      for (const child of children) {
        await m.update(Booking, child.id, {
          status: BookingStatus.cancelled,
          cancelledAt: now,
          // Neither party chose this — the cart lost a race or was paid after
          // release. Nothing is withheld from a traveler in that position.
          cancelledBy: CancelledBy.system,
          cancelReason: reason,
          paymentStatus: PaymentStatus.refunded,
          refundAmountCents: child.totalCents,
          holdExpiresAt: null,
          stripeClientSecret: null,
        });
        await this.bookingsService.applySettlement(m, child.id);
      }
      await m.update(BookingGroup, group.id, {
        status: BookingGroupStatus.cancelled,
        holdExpiresAt: null,
        stripeClientSecret: null,
      });
    });
    this.logger.warn(
      `Cart ${group.id} refunded in full (${group.totalCents} cents): ${reason}`,
    );

    if (notify) {
      const updated = await this.bookingRepo.find({
        where: { bookingGroupId: group.id },
      });
      for (const b of updated) {
        await this.bookingsService.sendBookingCancellationNotifications(
          b,
          b.totalCents,
          'host',
        );
      }
    }
  }

  /** Prefixes a per-listing validation error with the listing's name. */
  private withListingName<T>(property: Property, fn: () => T): T {
    try {
      return fn();
    } catch (err) {
      throw this.nameError(property, err);
    }
  }

  private async withListingNameAsync<T>(
    property: Property,
    fn: () => Promise<T>,
  ): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      throw this.nameError(property, err);
    }
  }

  private nameError(property: Property, err: unknown): unknown {
    if (err instanceof BadRequestException) {
      return new BadRequestException(`${property.title}: ${err.message}`);
    }
    return err;
  }

  private toGroupResponse(
    group: BookingGroup,
    bookings: BookingResponseDto[],
  ): BookingGroupResponseDto {
    const dto = new BookingGroupResponseDto();
    dto.id = group.id;
    dto.travelerId = group.travelerId;
    dto.hostId = group.hostId;
    dto.status = group.status;
    dto.totalCents = group.totalCents;
    dto.currency = group.currency;
    dto.stripeClientSecret = group.stripeClientSecret;
    dto.stripePaymentIntentId = group.stripePaymentIntentId;
    dto.holdExpiresAt = group.holdExpiresAt?.toISOString() ?? null;
    dto.paymentMethod = group.paymentMethod;
    dto.createdAt = group.createdAt.toISOString();
    dto.updatedAt = group.updatedAt.toISOString();
    dto.bookings = bookings;
    return dto;
  }
}
