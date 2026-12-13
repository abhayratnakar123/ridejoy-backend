import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  DataSource,
  EntityManager,
  In,
  QueryFailedError,
} from 'typeorm';
import { ConfigService } from '@nestjs/config';
import {
  PROMO_INVALID_MESSAGE,
  PROMO_USED_MESSAGE,
  isNoTravelerFeeCode,
  normalizePromoCode,
} from './promo-codes';
import {
  Booking,
  BookingStatus,
  BookingType,
  CancelledBy,
  PaymentStatus,
  HostApprovalStatus,
  type CapacityOverageSnapshot,
} from './entities/booking.entity';
import { BookingHorse } from './entities/booking-horse.entity';
import {
  computeRefundCents,
  daysUntilCheckIn,
  PolicySources,
  resolveEffectivePolicy,
  describePolicy,
} from './cancellation-policy';
import {
  deriveRetention,
  settleCancellation,
  type Settlement,
} from './cancellation-settlement';
import { CancellationPoliciesService } from '../modules/cancellation-policies/cancellation-policies.service';
import {
  BookingRefundAdjudication,
  RefundAdjudicationStatus,
} from './entities/booking-refund-adjudication.entity';
import { User } from '../users/entities/user.entity';
import { Review } from '../reviews/entities/review.entity';
import { TravelerProfile } from '../modules/traveler-profile/entities/traveler-profile.entity';
import { BusinessProfile } from '../modules/business-profile/entities/business-profile.entity';
import {
  allowsDayUse,
  allowsMultiDayExperience,
  maxExperienceDaysOf,
  Property,
} from '../modules/properties/entities/property.entity';
import { PropertyCalendar } from '../modules/properties/entities/property-calendar.entity';
import { PropertyMedia } from '../modules/properties/entities/property-media.entity';
import { Listing } from '../listings/entities/listing.entity';
import {
  StripeService,
  buildStripeShipping,
} from '../services/stripe/stripe.service';
import { resolveDisplayName } from '../utils/display-name.util';
import { EmailService } from '../services/email/email.service';
import { TwilioService } from '../services/twilio/twilio.service';
import { PushService } from '../services/push/push.service';
import {
  hostBookingPushData,
  PushChannel,
  travelerBookingPushData,
} from '../services/push/push-types';
import { MessagingService } from '../messaging/messaging.service';
import { PaymentPlansService } from './payment-plans.service';
import { loadHorsesByIds, normalizeHorse } from '../utils/horse.util';
import { CoHostsService } from '../modules/cohosts/cohosts.service';
import { PlatformSettingsService } from '../settings/platform-settings.service';
import {
  datesInRange,
  isCheckInInPast,
  normalizeStayRange,
} from '../utils/stay-dates.util';
import { hostResponseDeadline } from './host-response-window';
import {
  AvailabilityService,
  SchedulingModel,
  schedulingModelOf,
  experienceSlotsOf,
  type ExperienceSlot,
} from '../availability/availability.service';
import {
  isConvertibleOverage,
  maxWithApproval,
} from '../availability/over-capacity';
import {
  BookingEmailData,
  BookingCancellationEmailData,
} from '../services/email/templates/email-templates';
import { CancellationPreviewDto } from './dto/cancellation-preview.dto';
import {
  BookingShippingAddressDto,
  CreateBookingDto,
  PriceBreakdownDto,
} from './dto/create-booking.dto';
import type { CreateBookingItemDto } from './dto/create-booking-checkout.dto';
import {
  BookingResponseDto,
  PropertySnapshotDto,
  HostSnapshotDto,
  TravelerSnapshotDto,
  HorseSnapshotDto,
  RefundStatus,
} from './dto/booking-response.dto';
import {
  HostStatsResponseDto,
  PropertyStatDto,
} from './dto/host-stats-response.dto';

/**
 * Payment states that mean the traveler actually paid at some point (still
 * holding the funds, fully refunded, or partially refunded). Bookings outside
 * this set were never paid — `pending` (unpaid cart) or `failed` (abandoned /
 * gateway failure) — and must not surface in traveler or host booking lists.
 */
export const HOST_BOOKINGS_VIEWS = ['requests', 'upcoming', 'current', 'past', 'cancelled'] as const;
export type HostBookingsView = (typeof HOST_BOOKINGS_VIEWS)[number];

export interface HostEarningsDto {
  subtotalCents: number;
  hostFeePercent: number;
  hostFeeCents: number;
  payoutCents: number;
}

/** What the host takes home from a booking's base amount, after the host fee. */
export function hostEarningsFor(subtotalCents: number, hostFeePercent: number): HostEarningsDto {
  const hostFeeCents = Math.round(subtotalCents * (hostFeePercent / 100));
  return { subtotalCents, hostFeePercent, hostFeeCents, payoutCents: subtotalCents - hostFeeCents };
}

const PAID_PAYMENT_STATUSES: PaymentStatus[] = [
  PaymentStatus.succeeded,
  PaymentStatus.refunded,
  PaymentStatus.partial_refund,
];

/**
 * Payment states in which money was actually captured, so there is something
 * to divide between the traveler, the host and the platform.
 *
 * A voided hold (`failed`) or an abandoned checkout (`pending`) collected
 * nothing — settling one would credit the platform a fee it never took.
 */
const SETTLED_PAYMENT_STATUSES: PaymentStatus[] = [
  PaymentStatus.succeeded,
  PaymentStatus.refunded,
  PaymentStatus.partial_refund,
];

/**
 * Adjudication states in which an admin still owes a decision, so the money is
 * not finally allocated and nothing may be credited to the host yet.
 */
const OPEN_ADJUDICATION_STATUSES: RefundAdjudicationStatus[] = [
  RefundAdjudicationStatus.pending,
  RefundAdjudicationStatus.settling,
  RefundAdjudicationStatus.failed,
];

/**
 * The party size a per-person rate multiplies against.
 *
 * Day experiences are usually priced per rider or per adult/child, so the rate
 * can't be read off the listing alone the way a nightly rate can. Everything
 * falls back to a party of one, which is what the nightly ladder assumed
 * before per-person pricing existed.
 */
export function partyOf(dto: {
  guestCount?: number;
  adultCount?: number;
  children02Count?: number;
  children38Count?: number;
  adolescentsCount?: number;
}): { guests: number; adults: number; children: number } {
  const children =
    (dto.children02Count ?? 0) +
    (dto.children38Count ?? 0) +
    (dto.adolescentsCount ?? 0);
  const guests = Math.max(1, dto.guestCount ?? dto.adultCount ?? 1);
  return { guests, adults: dto.adultCount ?? Math.max(1, guests - children), children };
}

/**
 * How long a `pending` booking holds its dates while the traveler is in the
 * Stripe checkout sheet. After this window the hold is treated as expired by
 * the availability check (the dates free up immediately) and the cleanup cron
 * voids the abandoned PaymentIntent. Kept short so abandoned checkouts don't
 * lock inventory for other travelers.
 */
const HOLD_WINDOW_MINUTES = 10;
export const HOLD_WINDOW_MS = HOLD_WINDOW_MINUTES * 60 * 1000;

/** Shown when a single-booking action would void a cart's shared payment. */
const CART_ITEM_PENDING_MESSAGE =
  'This booking is part of a cart checkout that has not been paid yet — release the cart instead';

/**
 * Extra hold granted once a payment reaches `processing` — an async BNPL charge
 * that Stripe has accepted but not yet settled. Longer than the initial window
 * because the money is effectively committed at this point, so holding the dates
 * is the right trade against double-booking a traveler who has already financed
 * the stay.
 */
export const PROCESSING_HOLD_MS = 60 * 60 * 1000;

/**
 * Grace period the cleanup cron allows past hold expiry when a PaymentIntent
 * sits in `requires_action` — the traveler is off-site actively completing a
 * flow (an Affirm/Klarna application, or 3DS). Voiding the PaymentIntent there
 * kills a payment mid-application, which is exactly what a 10-minute window
 * would otherwise do to every BNPL checkout.
 */
export const REDIRECT_GRACE_MS = 60 * 60 * 1000;

/**
 * What each capacity gate counts, for the host-facing overage summary.
 * "your maximum is 4 guests" reads; "your maximum is 4 guests_per_unit" does not.
 */
const GATE_NOUN: Record<string, string> = {
  units: 'units',
  guests: 'guests',
  horses: 'stalls',
};

/**
 * How many listing photos are dropped into the chat under a "booking confirmed"
 * message. Each one is its own bubble, so this is a scroll-length cap, not a
 * storage one — the cover plus a few is enough to jog the traveler's memory of
 * what they booked without burying the thread.
 */
const BOOKING_CHAT_PHOTO_LIMIT = 4;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);
  private readonly currency: string;
  private readonly frontendUrl: string;

  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(PropertyCalendar)
    private readonly calendarRepo: Repository<PropertyCalendar>,
    @InjectRepository(PropertyMedia)
    private readonly propertyMediaRepo: Repository<PropertyMedia>,
    @InjectRepository(Listing)
    private readonly listingRepo: Repository<Listing>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Review)
    private readonly reviewRepo: Repository<Review>,
    @InjectRepository(TravelerProfile)
    private readonly travelerProfileRepo: Repository<TravelerProfile>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepo: Repository<BusinessProfile>,
    @InjectRepository(BookingRefundAdjudication)
    private readonly adjudicationRepo: Repository<BookingRefundAdjudication>,
    private readonly cancellationPolicies: CancellationPoliciesService,
    private readonly stripeService: StripeService,
    private readonly emailService: EmailService,
    private readonly twilioService: TwilioService,
    private readonly pushService: PushService,
    private readonly messagingService: MessagingService,
    private readonly coHostsService: CoHostsService,
    private readonly platformSettingsService: PlatformSettingsService,
    private readonly configService: ConfigService,
    private readonly availabilityService: AvailabilityService,
    private readonly dataSource: DataSource,
    private readonly paymentPlans: PaymentPlansService,
  ) {
    this.currency = this.configService.get<string>('STRIPE_CURRENCY') ?? 'usd';
    this.frontendUrl =
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
  }

  // ─── INITIATE BOOKING ──────────────────────────────────────────────────────

  async initiateBooking(
    travelerId: string,
    dto: CreateBookingDto,
  ): Promise<BookingResponseDto> {
    const bookingType = dto.bookingType ?? BookingType.instant;

    // 1. Validate dates. A same-day request is a valid day-use stay; it comes
    // back normalized to check-out = check-in + 1 day so the availability
    // queries below (which all assume a half-open range) actually see it.
    const stay = normalizeStayRange(dto.checkInDate, dto.checkOutDate);
    if (!stay.ok) {
      throw new BadRequestException(stay.reason);
    }
    // `isDayUse` is only *permitted* once we know the listing sells single
    // days, which needs the property row — `reserveBookingInTx` makes that call.
    const { checkOutDate, nights, isDayUse } = stay;

    if (isCheckInInPast(dto.checkInDate)) {
      throw new BadRequestException('Check-in date must be in the future');
    }

    // 1b. Which saved horses are coming. Resolved before the transaction so a
    // bad horse id fails without taking the property lock.
    const savedHorseIds = await this.resolveSavedHorseIds(travelerId, dto);

    // 1c. Payment plan. The traveler's Stripe Customer is needed to save the
    // card for later payments, and creating one is a network call, so it
    // happens before the property lock.
    const wantsPlan = dto.paymentOption === 'plan';
    if (wantsPlan && !dto.acceptPaymentPlanTerms) {
      throw new BadRequestException(
        'Please agree to the payment plan terms to pay this way.',
      );
    }
    const planCustomerId = wantsPlan
      ? await this.ensureStripeCustomer(travelerId)
      : null;

    // Run availability checks and booking insertion in a locked transaction
    const { savedBooking, pricePerNight, resumed, supersededPaymentIntentId } =
      await this.dataSource.transaction(async (manager) => {
        const propertyRepo = manager.getRepository(Property);
        const listingRepo = manager.getRepository(Listing);
        const bookingRepo = manager.getRepository(Booking);

        // 1. Fetch property AND lock the row so concurrent bookings MUST wait in line
        const property = await propertyRepo
          .createQueryBuilder('property')
          .setLock('pessimistic_write')
          .where('property.id = :id AND property.status = :status', {
            id: dto.propertyId,
            status: 'active',
          })
          .getOne();

        if (!property) {
          throw new NotFoundException('Property not found or not available');
        }

        // 2. Verify it has a published listing
        const listing = await listingRepo.findOne({
          where: { propertyId: dto.propertyId, status: 'published' },
        });
        if (!listing) {
          throw new NotFoundException('Property is not published for booking');
        }

        this.assertUnitsFit(property, dto);

        const now = new Date();
        const holdExpiresAt = new Date(now.getTime() + HOLD_WINDOW_MS);

        // 2b. RESUME / SUPERSEDE the traveler's own in-progress hold.
        // A traveler can only have ONE live checkout hold per property. If they
        // abandoned a Stripe sheet and came back:
        //   • same dates + still live  → RESUME the existing hold (return its
        //     PaymentIntent) so they never see "already booked" for their own hold.
        //   • different dates / expired → SUPERSEDE: cancel the old hold so its
        //     dates (e.g. nights they dropped) are freed immediately, then make a
        //     fresh hold below. The old PaymentIntent is voided after the tx.
        // The property row lock above serialises this against a double-submit.
        const ownPendingHold = await bookingRepo
          .createQueryBuilder('b')
          .where('b.propertyId = :pid', { pid: dto.propertyId })
          .andWhere('b.travelerId = :tid', { tid: travelerId })
          .andWhere('b.status = :pending', { pending: BookingStatus.pending })
          // A cart item shares its PaymentIntent with the rest of the cart —
          // superseding it here would void the whole cart. It is left alone
          // (its live hold still counts toward capacity below).
          .andWhere('b.bookingGroupId IS NULL')
          .getOne();

        let supersededPaymentIntentId: string | null = null;
        if (ownPendingHold) {
          const sameDates =
            ownPendingHold.checkInDate === dto.checkInDate &&
            ownPendingHold.checkOutDate === checkOutDate;
          const live =
            !!ownPendingHold.holdExpiresAt &&
            ownPendingHold.holdExpiresAt > now;

          // A hold made for the other way of paying can't be resumed: its
          // PaymentIntent is for a different amount.
          const samePaymentOption = !!ownPendingHold.paymentPlan === wantsPlan;
          // Nor can one for a different amount — e.g. the traveler went back
          // and applied a promo code or picked an add-on.
          const sameAmount =
            ownPendingHold.totalCents ===
            Math.round(dto.price_breakdown.total_cost * 100);
          if (sameDates && live && samePaymentOption && sameAmount) {
            // RESUME — refresh the countdown and hand back the same PaymentIntent.
            ownPendingHold.holdExpiresAt = holdExpiresAt;
            const resumed = await bookingRepo.save(ownPendingHold);
            return {
              savedBooking: resumed,
              pricePerNight: this.getBaseRate(property, partyOf(dto)),
              resumed: true,
              supersededPaymentIntentId: null,
            };
          }

          // SUPERSEDE — drop the stale/changed hold so its dates free up now.
          supersededPaymentIntentId = ownPendingHold.stripePaymentIntentId;
          await bookingRepo.update(ownPendingHold.id, {
            status: BookingStatus.cancelled,
            cancelledAt: now,
            cancelledBy: CancelledBy.traveler,
            cancelReason:
              'Superseded by a new booking attempt by the same traveler',
            paymentStatus: PaymentStatus.failed,
            holdExpiresAt: null,
          });
        }

        // 3–8. Host availability, host blocks, capacity, pricing, insert the
        // pending row and its horses. Shared with cart checkout.
        const pricePerNight = this.getBaseRate(property, partyOf(dto));
        const savedBooking = await this.reserveBookingInTx(manager, {
          travelerId,
          dto,
          currency: dto.currency,
          property,
          listing,
          checkOutDate,
          isDayUse,
          savedHorseIds,
          holdExpiresAt,
        });

        if (wantsPlan) {
          const schedule = this.paymentPlans.scheduleFor(
            property,
            savedBooking.totalCents,
            savedBooking.serviceFeesCents,
            dto.checkInDate,
          );
          if (!schedule) {
            throw new BadRequestException(
              "A payment plan isn't available for this trip. Please pay in full.",
            );
          }
          await this.paymentPlans.attach(
            manager,
            savedBooking,
            schedule,
            planCustomerId!,
          );
        }

        return {
          savedBooking,
          pricePerNight,
          resumed: false,
          supersededPaymentIntentId,
        };
      });

    // If we resumed the traveler's own existing hold, its PaymentIntent is
    // already attached — hand it straight back without creating a new one.
    if (resumed) {
      this.logger.log(
        `Booking ${savedBooking.id} resumed by traveler ${travelerId} for property ${dto.propertyId} (hold refreshed)`,
      );
      return this.toResponseDto(savedBooking, { nights, pricePerNight });
    }

    // A superseded hold's PaymentIntent is now orphaned — void it best-effort so
    // we don't leave an uncaptured PI lying around. The booking row is already
    // cancelled inside the transaction.
    if (supersededPaymentIntentId) {
      try {
        await this.stripeService.cancelPaymentIntent(supersededPaymentIntentId);
      } catch (err: any) {
        this.logger.warn(
          `Could not void superseded PaymentIntent ${supersededPaymentIntentId}: ${err.message}`,
        );
      }
    }

    const shipping = await this.resolveShipping(
      travelerId,
      dto.shippingAddress,
    );

    // 7. Create Stripe PaymentIntent (run outside db lock to keep transaction time extremely short!)
    try {
      const { id: paymentIntentId, clientSecret } =
        await this.stripeService.createPaymentIntent(
          savedBooking.totalCents,
          this.currency,
          {
            bookingId: savedBooking.id,
            travelerId,
            propertyId: dto.propertyId,
            hostId: savedBooking.hostId!,
            bookingType: savedBooking.bookingType,
            checkInDate: dto.checkInDate,
            checkOutDate,
            ...(savedBooking.paymentPlan ? { paymentPlan: '1' } : {}),
          },
          {
            // Pay-later (Affirm / Klarna / Cash App Afterpay) is limited to
            // `instant` bookings. On a `request` booking the traveler is charged
            // in full before the host decides, so a decline would mean unwinding
            // a loan the traveler already opened — and BNPL refunds are async and
            // non-cancellable. Every BNPL method is redirect-based, so blocking
            // redirects leaves card as the only option for request bookings.
            //
            // A payment plan charges the same card again later, and only cards
            // (and wallets) can be saved for that, so it is card-only too.
            allowRedirects:
              savedBooking.bookingType === BookingType.instant &&
              !savedBooking.paymentPlan,
            shipping,
            ...(savedBooking.paymentPlan
              ? {
                  customerId: savedBooking.paymentPlan.stripeCustomerId,
                  saveCardForLater: true,
                }
              : {}),
          },
        );
        if (savedBooking.paymentPlan) {
          await this.paymentPlans.setDepositPaymentIntent(
            savedBooking.id,
            paymentIntentId,
          );
        }

      await this.bookingRepo.update(savedBooking.id, {
        stripePaymentIntentId: paymentIntentId,
        stripeClientSecret: clientSecret,
      });
      savedBooking.stripePaymentIntentId = paymentIntentId;
      savedBooking.stripeClientSecret = clientSecret;
    } catch (err) {
      // Roll back the booking if Stripe fails
      await this.bookingRepo.delete(savedBooking.id);
      this.logger.error('Stripe PaymentIntent creation failed', err);
      throw new BadRequestException(
        'Payment service unavailable. Please try again.',
      );
    }

    this.logger.log(
      `Booking ${savedBooking.id} initiated by traveler ${travelerId} for property ${dto.propertyId} (${bookingType})`,
    );

    return this.toResponseDto(savedBooking, { nights, pricePerNight });
  }

  // ─── SHARED CHECKOUT BUILDING BLOCKS (single booking + cart) ────────────────

  /**
   * A cheap pre-lock rejection of a request for far more units than exist.
   * Omitted by older clients and by every single-unit property → 1, which is
   * the whole place when `unitsTotal` is 1.
   *
   * This used to refuse anything over `unitsTotal`, which made it impossible
   * for the units gate to ever reach the one place that decides whether an
   * overage becomes a host-approval request — it runs BEFORE
   * `reserveBookingInTx`, so it got there first every time. It now only stops
   * what would never be asked about at all; the real decision (fits / ask the
   * host / refuse) happens once, in `reserveBookingInTx`.
   *
   * A listing that never declared its inventory keeps the old hard limit: with
   * no host-set number to be over, there is nothing to ask permission for.
   */
  assertUnitsFit(
    property: Property,
    dto: Pick<CreateBookingDto, 'unitsCount'>,
  ): number {
    const capacity = AvailabilityService.capacityOf(property);
    const unitsCount = dto.unitsCount ?? 1;
    const ceiling = capacity.unitsDeclared
      ? maxWithApproval(capacity.unitsTotal)
      : capacity.unitsTotal;
    if (unitsCount > ceiling) {
      throw new BadRequestException(
        `This property has ${capacity.unitsTotal} ${
          capacity.unitsTotal === 1 ? 'unit' : 'units'
        } — you asked for ${unitsCount}`,
      );
    }
    return unitsCount;
  }

  /**
   * Validates one stay against a property that the caller has ALREADY locked
   * FOR UPDATE inside `manager`'s transaction, then inserts its `pending` row
   * and horse links. Throws BadRequest when the stay does not fit.
   *
   * Used by the single-booking flow and, once per listing, by cart checkout.
   */
  async reserveBookingInTx(
    manager: EntityManager,
    args: {
      travelerId: string;
      dto: CreateBookingItemDto;
      currency: string;
      property: Property;
      listing: Listing;
      /** Normalized by `normalizeStayRange` — never the raw request value. */
      checkOutDate: string;
      /**
       * The traveler asked for one date and `checkOutDate` above is the `+1 day`
       * storage form. Only day-experience listings may be booked this way; the
       * gate below is the only place that holds both the flag and the property.
       */
      isDayUse: boolean;
      savedHorseIds: string[];
      holdExpiresAt: Date;
      bookingGroupId?: string | null;
    },
  ): Promise<Booking> {
    const {
      travelerId,
      dto,
      currency,
      property,
      listing,
      savedHorseIds,
      holdExpiresAt,
    } = args;
    const calendarRepo = manager.getRepository(PropertyCalendar);
    const bookingRepo = manager.getRepository(Booking);
    const bookingType = dto.bookingType ?? BookingType.instant;
    const unitsCount = dto.unitsCount ?? 1;
    // `horseCount` and the horse list were independent, which is how a booking
    // ended up claiming two horses while naming one. An explicit count still
    // wins (a traveler may bring horses they never saved), but it can no longer
    // be *fewer* than the horses actually attached.
    const horseCount = Math.max(dto.horseCount ?? 0, savedHorseIds.length);

    // 2c. Re-normalize now that the property is loaded — the pre-transaction
    // pass (`initiateBooking`/cart checkout) runs before the property is known
    // and defaults permissively, so this is the one authoritative check for
    // both "is a single date even a stay here" and "does this range qualify as
    // a multi-day experience." A same-day request on a listing that doesn't
    // sell single days, or a date-range request on a day-experience listing
    // that hasn't opted into multi-day, is a mistake either way — silently
    // turning it into an ordinary night(s) books the traveler something they
    // never asked for.
    const stay = normalizeStayRange(dto.checkInDate, dto.checkOutDate, {
      allowDayUse: allowsDayUse(property),
      allowMultiDay: allowsMultiDayExperience(property),
      maxDays: maxExperienceDaysOf(property),
    });
    if (!stay.ok) {
      throw new BadRequestException(stay.reason);
    }
    const { checkOutDate, isDayUse } = stay;

    // 3. Did the host open these dates at all?
    //
    // The gates below are all opt-OUT — they ask whether something closed
    // the date. A `select_dates` listing is the opposite: every date is
    // closed until the host picks it, and a seasonal listing is closed
    // outside its season. Without this gate a traveler could book straight
    // past the host's own availability by calling the API directly, since
    // an unpicked date simply has no `property_calendars` row to find.
    const closedDates = await this.availabilityService.closedDates(
      property,
      dto.checkInDate,
      checkOutDate,
      manager,
    );
    if (closedDates.length > 0) {
      throw new BadRequestException(
        `The host is not accepting bookings on ${closedDates[0]}`,
      );
    }

    // 4. Check for HOST calendar blocks.
    //
    // Auto-blocks ("sold out") are excluded: they're a cached view of the
    // capacity sum in step 5, which is authoritative and produces a far
    // better message. Counting them here would tell a traveler the host
    // blocked a date that is merely full — or, if the cache were stale,
    // reject a date that actually has units free.
    const blocked = await calendarRepo
      .createQueryBuilder('cal')
      .where('cal.propertyId = :propertyId', { propertyId: dto.propertyId })
      .andWhere('cal.date >= :checkIn', { checkIn: dto.checkInDate })
      .andWhere('cal.date < :checkOut', { checkOut: checkOutDate })
      .andWhere('cal.isBlocked = true')
      .andWhere('cal.isAutoBlocked = false')
      .getCount();
    if (blocked > 0) {
      throw new BadRequestException(
        'Some of the selected dates are blocked by the host',
      );
    }

    // 4b. Day-experience time slot.
    //
    // A listing with recurring slots configured (`recurringSchedule.slots`)
    // books against ONE of them, not the whole day — see `experienceSlotsOf`.
    // Listings with no slots configured are entirely unaffected.
    const slots = experienceSlotsOf(property);
    let activeSlot: ExperienceSlot | null = null;
    if (slots.length > 0) {
      if (!dto.slotStartTime) {
        throw new BadRequestException(
          'Pick a time slot for this experience',
        );
      }
      activeSlot = slots.find((s) => s.startTime === dto.slotStartTime) ?? null;
      if (!activeSlot) {
        throw new BadRequestException(
          'That is not a valid time slot for this experience',
        );
      }
    }

    // 5. Check capacity for the requested dates.
    //
    // This used to reject on ANY overlapping booking, which meant the first
    // guest to book a 10-stall barn sold out the other nine. Now the gates
    // (units, guests-per-unit, minimum party size, total guests, stalls)
    // are summed per night and compared against the property's capacity — see
    // AvailabilityService. `units_total` defaults to 1, so a property that
    // hasn't declared its inventory still behaves all-or-nothing.
    //
    // The property row is already locked FOR UPDATE by the caller, so this sum
    // is serialised against a concurrent checkout on the same property and two
    // travelers can't both claim the last unit.
    //
    // A booking consumes inventory if it is committed (awaiting_host /
    // confirmed / completed) or is a pending hold that is still live.
    // Expired holds are ignored so an abandoned checkout never keeps units
    // locked. The traveler's own pending hold was resumed/superseded by the
    // caller, so it can't count against them here.
    const propCapacity = AvailabilityService.capacityOf(property);
    // A slot's own maxGuests replaces the listing-level guestCapacity/units
    // gates for this booking — those are checked separately below, per slot,
    // instead of per whole day. minGuestCapacity and numberOfHorses are
    // unrelated to which slot was picked, so they stay in force unchanged.
    const capacityForGates = activeSlot
      ? {
          ...propCapacity,
          guestCapacity: null,
          guestsPerUnit: null,
          unitsTotal: Number.MAX_SAFE_INTEGER,
          unitsDeclared: false,
        }
      : propCapacity;
    const capReq = {
      propertyId: dto.propertyId,
      checkInDate: dto.checkInDate,
      checkOutDate,
      units: unitsCount,
      guests: dto.guestCount ?? 1,
      horses: horseCount + (dto.guestHorseCount ?? 0),
    };
    const capacity = await this.availabilityService.checkCapacity(
      capacityForGates,
      capReq,
      manager,
    );

    /*
     * A party bigger than a maximum the HOST set is something the host can say
     * yes to, so it becomes a request for them to approve rather than a lost
     * booking. Dates another traveler already took are not — the host could
     * only decline, so that stays a refusal.
     */
    // A "Request to Book" listing sends every booking to the host, whatever the
    // client asked for — same reasoning as the overage conversion below.
    // A host whose ID isn't verified yet can't confirm anything, so every
    // booking at their listings is a request they approve once verified.
    let effectiveType =
      schedulingModelOf(property) === SchedulingModel.requestToBook ||
      !(await this.isHostIdVerified(property.ownerId, manager))
        ? BookingType.request
        : bookingType;
    let capacityOverage: CapacityOverageSnapshot | null = null;

    if (!capacity.ok) {
      const breaches = AvailabilityService.staticBreaches(
        capacityForGates,
        capReq,
      );
      const convertible = breaches.filter((b) => b.convertible);

      // An availability shortfall, or a breach of a gate the host cannot waive
      // (too few guests; a party that simply needs to book more units).
      if (
        capacity.breach !== 'static' ||
        convertible.length === 0 ||
        breaches.some((b) => !b.convertible)
      ) {
        throw new BadRequestException(capacity.reason);
      }

      // Past what is worth asking about at all.
      const beyond = convertible.find((b) => !isConvertibleOverage(b));
      if (beyond) {
        throw new BadRequestException(
          `This listing takes up to ${beyond.limit}. We can ask the host to make room for up to ${maxWithApproval(
            beyond.limit,
          )} — ${beyond.requested} is more than they can take.`,
        );
      }

      /*
       * Is the overage the ONLY thing in the way? The static gates answer
       * before the calendar is read, so a party can be over the maximum AND
       * have had its dates taken — and the first answer hides the second.
       * Re-run the gates with the party shrunk to the host's own maximum: if it
       * still fails, no approval could rescue it.
       */
      const residual = await this.availabilityService.checkCapacity(
        capacityForGates,
        AvailabilityService.clampToCapacity(capacityForGates, capReq),
        manager,
      );
      if (!residual.ok) {
        throw new BadRequestException(residual.reason);
      }

      /*
       * Converted regardless of the booking type the client asked for. The
       * host has to approve an over-capacity party either way, and keying this
       * off the client's own flag would turn `bookingType` into a capacity
       * bypass — send "request" and put fifty guests on a four-guest listing.
       */
      effectiveType = BookingType.request;
      capacityOverage = {
        breaches: convertible.map(({ gate, limit, requested }) => ({
          gate: gate as 'units' | 'guests' | 'horses',
          limit,
          requested,
        })),
        summary: convertible
          .map(
            (b) =>
              `Party of ${b.requested} — your maximum is ${b.limit} ${
                GATE_NOUN[b.gate] ?? b.gate
              }`,
          )
          .join('. '),
        convertedAt: new Date().toISOString(),
      };
      this.logger.log(
        `Property ${dto.propertyId}: over-capacity booking converted to a request (${capacityOverage.summary})`,
      );
    }

    // 5b. Slot capacity — a hard ceiling, with no over-capacity/host-approval
    // path. Checked after the listing-level gates so a slot that's full on an
    // otherwise-open date still gets its own clear message.
    //
    // On a multi-day experience the SAME slot time repeats every day of the
    // span — checked and reserved independently per day, since a different set
    // of guests could already have filled it on any one of those days.
    if (activeSlot) {
      for (const date of datesInRange(dto.checkInDate, checkOutDate)) {
        const slotUsage = await this.availabilityService.getSlotUsage(
          dto.propertyId,
          date,
          activeSlot.startTime,
          { manager },
        );
        const slotCapacity = this.availabilityService.checkSlotCapacity(
          activeSlot,
          slotUsage,
          capReq.guests,
          date,
        );
        if (!slotCapacity.ok) {
          throw new BadRequestException(slotCapacity.reason);
        }
      }
    }

    // 6. Pricing — use breakdown provided by frontend (values are in dollars, convert to cents)
    const { price_breakdown } = dto;
    const baseAmountCents = Math.round((price_breakdown.night_rate ?? 0) * 100);
    const serviceFeesCents = Math.round(
      (price_breakdown.service_fee ?? 0) * 100,
    );
    const totalCents = Math.round(price_breakdown.total_cost * 100);

    // 6a. Promo code. Checked here, inside the transaction, so cart checkout
    // and single bookings share the one rule.
    const discountCode = await this.resolvePromoCode(
      manager,
      travelerId,
      dto.discountCode,
      args.bookingGroupId ?? null,
    );

    await this.auditServiceFee(price_breakdown, discountCode !== null);

    // 6b. Freeze the cancellation terms onto the booking.
    //
    // Read inside this transaction so the snapshot matches the listing as it
    // stands at purchase. Without it, a host editing their policy between
    // booking and cancellation would retroactively change what this traveler
    // is owed.
    const policySnapshot = await this.buildPolicySnapshot(manager, property);

    // 7. Create and save the booking record (this commits the pending state)
    const booking = bookingRepo.create({
      travelerId,
      propertyId: dto.propertyId,
      hostId: property.ownerId,
      listingId: listing.id,
      bookingGroupId: args.bookingGroupId ?? null,
      // Both types start as `pending`. Payment hasn't happened yet, so the
      // host must NOT see this booking as actionable. A request booking only
      // becomes `awaiting_host` (host approve/reject) once payment succeeds —
      // see confirmBooking().
      status: BookingStatus.pending,
      // `effectiveType`, not the client's `bookingType`: an over-capacity party
      // is converted to a request above regardless of what was asked for.
      bookingType: effectiveType,
      paymentStatus: PaymentStatus.pending,
      hostApprovalStatus:
        effectiveType === BookingType.request
          ? HostApprovalStatus.pending
          : HostApprovalStatus.not_required,
      capacityOverage,
      // Soft-hold the dates for the checkout window.
      holdExpiresAt,
      checkInDate: dto.checkInDate,
      checkOutDate,
      isDayUse,
      slotStartTime: activeSlot?.startTime ?? null,
      slotEndTime: activeSlot?.endTime ?? null,
      guestCount: dto.guestCount ?? 1,
      unitsCount,
      baseAmountCents,
      serviceFeesCents,
      totalCents,
      currency: currency.toLowerCase(),
      priceBreakdown: price_breakdown as unknown as Record<string, number>,
      cancellationPolicyId: (policySnapshot['policyId'] as string) ?? null,
      cancellationPolicySnapshot: policySnapshot,
      notes: dto.notes ?? null,
      // Guests breakdown
      adultCount: dto.adultCount ?? 1,
      children02Count: dto.children02Count ?? 0,
      children38Count: dto.children38Count ?? 0,
      adolescentsCount: dto.adolescentsCount ?? 0,
      horseCount,
      // Saved Horse & Custom/Guest Horse details. The column keeps the
      // first horse so clients still reading `savedHorseId` are unaffected;
      // `booking_horses` below is the full list.
      savedHorseId: savedHorseIds[0] ?? null,
      guestHorseCount: dto.guestHorseCount ?? 0,
      guestHorseBirthday: dto.guestHorseBirthday ?? null,
      guestHorseGender: dto.guestHorseGender ?? null,
      guestHorseBreed: dto.guestHorseBreed ?? null,
      // Pets
      dogCount: dto.dogCount ?? 0,
      catCount: dto.catCount ?? 0,
      // Discount
      discountCode,
      // Additional Services (Booleans)
      feedTurnoutService: dto.feedTurnoutService ?? false,
      additionalHay: dto.additionalHay ?? false,
      additionalBedding: dto.additionalBedding ?? false,
      muckingServices: dto.muckingServices ?? false,
      // Required Acknowledgements (Booleans)
      confirmRigFit: dto.confirmRigFit ?? false,
      confirmHealthCertifications: dto.confirmHealthCertifications ?? false,
      purchaseTripInsurance: dto.purchaseTripInsurance ?? false,
      releaseOfLiabilityAcceptedAt: dto.acceptReleaseOfLiability
        ? new Date()
        : null,
    });
    const savedBooking = await bookingRepo.save(booking);

    // 8. Attach the horses. Same transaction as the booking, so a booking
    // never exists with a partial horse list.
    if (savedHorseIds.length > 0) {
      await manager.insert(
        BookingHorse,
        savedHorseIds.map((horseId, ordinal) => ({
          bookingId: savedBooking.id,
          horseId,
          ordinal,
        })),
      );
    }

    return savedBooking;
  }

  /**
   * The address Stripe attaches to the PaymentIntent as `shipping`.
   *
   * Affirm stays hidden in the Payment Element unless the PaymentIntent carries
   * a shipping address. Prefer one collected at checkout, since roughly a third
   * of travelers have no stored address and the profile can also be stale;
   * fall back to the profile when the client sends nothing. Best-effort
   * throughout: an incomplete address yields undefined and simply means no
   * Affirm for this booking — it must never block the payment itself.
   */
  /**
   * Payment Sheet saved-card setup for one unpaid PaymentIntent of this
   * traveler. Creates the traveler's Stripe Customer on first use, attaches it
   * to the PaymentIntent if it has none yet (holds made before saved cards
   * existed), and returns a CustomerSession for the Sheet.
   */
  async paymentSheetCustomer(
    travelerId: string,
    paymentIntentId: string,
  ): Promise<{ customerId: string; customerSessionClientSecret: string }> {
    const pi = await this.stripeService.retrievePaymentIntent(paymentIntentId);
    const owner = pi.metadata?.travelerId;
    if (!owner || owner !== travelerId) {
      throw new NotFoundException('Payment not found');
    }

    const customerId = await this.ensureStripeCustomer(travelerId);

    const piCustomer =
      typeof pi.customer === 'string' ? pi.customer : (pi.customer?.id ?? null);
    if (piCustomer && piCustomer !== customerId) {
      throw new BadRequestException(
        'This payment belongs to a different customer.',
      );
    }
    if (!piCustomer) {
      if (pi.status !== 'requires_payment_method') {
        throw new BadRequestException('This payment can no longer be changed.');
      }
      await this.stripeService.setPaymentIntentCustomer(pi.id, customerId);
    }

    const customerSessionClientSecret =
      await this.stripeService.createMobileCustomerSession(customerId);
    return { customerId, customerSessionClientSecret };
  }

  /**
   * The traveler's Stripe Customer, created on first use (or when the stored
   * one was deleted in Stripe).
   */
  async ensureStripeCustomer(travelerId: string): Promise<string> {
    const user = await this.userRepo.findOne({
      where: { id: travelerId },
      select: ['id', 'email', 'firstName', 'lastName', 'stripeCustomerId'],
    });
    if (!user) throw new NotFoundException('Traveler not found');

    let customerId = user.stripeCustomerId?.trim() || null;
    if (
      customerId &&
      !(await this.stripeService.customerIsUsable(customerId))
    ) {
      customerId = null;
    }
    if (!customerId) {
      const name = [user.firstName, user.lastName]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(' ');
      customerId = await this.stripeService.createCustomer({
        email: user.email,
        name: name || null,
        userId: user.id,
      });
      await this.userRepo.update(user.id, { stripeCustomerId: customerId });
    }
    return customerId;
  }

  async resolveShipping(
    travelerId: string,
    shippingAddress?: BookingShippingAddressDto,
  ): Promise<ReturnType<typeof buildStripeShipping>> {
    let shipping: ReturnType<typeof buildStripeShipping>;
    try {
      shipping = shippingAddress
        ? buildStripeShipping(shippingAddress)
        : undefined;

      if (!shipping) {
        // The address lives on `traveler_profiles` — that is where the app
        // writes it. `users` carries the same five columns but the traveler
        // flow never populates them, so reading `users` alone found nothing for
        // most travelers and silently dropped shipping (and with it Affirm).
        // Profile first, users second: both are checked because a handful of
        // older rows only ever had the users copy.
        const [profile, traveler] = await Promise.all([
          this.travelerProfileRepo.findOne({ where: { userId: travelerId } }),
          this.userRepo.findOne({
            where: { id: travelerId },
            select: [
              'id',
              'firstName',
              'lastName',
              'addressStreet1',
              'addressStreet2',
              'addressCity',
              'addressState',
              'addressZipcode',
            ],
          }),
        ]);

        // Name always comes from `users`: traveler_profiles only stores a
        // preferred name, and Stripe wants the legal-ish name on the address.
        const name = [traveler?.firstName, traveler?.lastName]
          .filter(Boolean)
          .join(' ');

        shipping =
          buildStripeShipping(
            profile && {
              name,
              line1: profile.addressStreet1,
              line2: profile.addressStreet2,
              city: profile.addressCity,
              state: profile.addressState,
              postalCode: profile.addressZipcode,
            },
          ) ??
          buildStripeShipping(
            traveler && {
              name,
              line1: traveler.addressStreet1,
              line2: traveler.addressStreet2,
              city: traveler.addressCity,
              state: traveler.addressState,
              postalCode: traveler.addressZipcode,
            },
          );
      }
    } catch (err: any) {
      this.logger.warn(
        `Could not resolve shipping address for traveler ${travelerId}: ${err.message}`,
      );
      shipping = undefined;
    }
    return shipping;
  }

  /**
   * Refunds a booking's payment. For a single booking this is exactly
   * `refundPaymentIntent(pi, amountCents)` — omitting the amount refunds the
   * whole PaymentIntent, as before.
   *
   * A cart booking shares its PaymentIntent with the rest of the cart, so a
   * "full refund" must mean THIS booking's total, never the whole intent.
   * The booking id rides along as Refund metadata so a later `refund.failed`
   * webhook can be matched to this booking rather than to every row on the
   * PaymentIntent.
   */
  async refundBookingPayment(
    booking: Booking,
    amountCents?: number,
  ): Promise<void> {
    if (!booking.stripePaymentIntentId) return;
    // A payment plan's money sits on several PaymentIntents.
    if (booking.paymentPlan) {
      await this.paymentPlans.refund(booking, amountCents);
      return;
    }
    const amount = booking.bookingGroupId
      ? (amountCents ?? booking.totalCents)
      : amountCents;
    if (booking.bookingGroupId && (!amount || amount <= 0)) {
      // An empty amount would be sent as "refund everything" — never for a cart.
      throw new BadRequestException(
        `Refusing to refund cart booking ${booking.id} without a positive amount`,
      );
    }
    await this.stripeService.refundPaymentIntent(
      booking.stripePaymentIntentId,
      amount,
      { bookingId: booking.id },
    );
  }

  /**
   * Single-booking cancel/release paths void the PaymentIntent while it is
   * still unpaid. On a cart item that would kill every booking in the cart, so
   * an unpaid cart item must be released as a whole (DELETE
   * /traveler/bookings/checkout/:groupId/hold). Paid cart items are refunded
   * one at a time like any other booking.
   */
  private assertNotPendingCartItem(booking: Booking): void {
    if (booking.bookingGroupId && booking.status === BookingStatus.pending) {
      throw new BadRequestException(CART_ITEM_PENDING_MESSAGE);
    }
  }

  // ─── CONFIRM BOOKING (webhook) ──────────────────────────────────────────────

  /**
   * @param paymentMethod Stripe payment method type that settled the charge
   *   (`card`, `affirm`, `klarna`, `cashapp`, …), when the caller knows it. The
   *   webhook passes it; the cleanup cron doesn't have it and omits it.
   */
  async confirmBooking(
    bookingId: string,
    paymentMethod?: string | null,
  ): Promise<void> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) {
      this.logger.warn(`Webhook: booking ${bookingId} not found`);
      return;
    }
    if (booking.status === BookingStatus.confirmed) return; // idempotent

    // For request-type bookings, payment success is what makes the booking
    // visible/actionable to the host: only now does it move to `awaiting_host`
    // so the host can approve/reject. It stays there until the host decides.
    if (booking.bookingType === BookingType.request) {
      // Idempotent: a re-delivered webhook must not re-notify the host.
      if (booking.status === BookingStatus.awaiting_host) return;
      // The host's clock starts now, when the request becomes actionable —
      // not at row creation, which for pay-later can be days earlier.
      booking.hostResponseDeadline = hostResponseDeadline(
        new Date(),
        booking.checkInDate!,
      );
      await this.bookingRepo.update(bookingId, {
        status: BookingStatus.awaiting_host,
        paymentStatus: PaymentStatus.succeeded,
        stripeClientSecret: null,
        holdExpiresAt: null,
        hostResponseDeadline: booking.hostResponseDeadline,
        ...(paymentMethod ? { paymentMethod } : {}),
      });
      this.logger.log(
        `Booking ${bookingId} payment captured — awaiting host approval (request type)`,
      );
      // The request is now actionable — tell the host (and co-hosts) to review it.
      await this.sendBookingRequestNotifications(booking);
      return;
    }

    let lostRace = false;
    await this.dataSource.transaction(async (mgr) => {
      // 0. Re-validate availability at confirm time (MMT-style last-second
      // check). Between this traveler starting checkout and the payment landing,
      // the property could have filled up — e.g. this hold expired, someone else
      // booked the last unit, then this traveler paid late. Lock the property row
      // and re-run the capacity gates. If they no longer fit, this payment lost
      // the race: don't confirm — we auto-refund right after.
      if (booking.propertyId && booking.checkInDate && booking.checkOutDate) {
        await mgr
          .getRepository(Property)
          .createQueryBuilder('p')
          .setLock('pessimistic_write')
          .where('p.id = :id', { id: booking.propertyId })
          .getOne();

        // Same capacity gates as create time, with THIS booking excluded from
        // the sum — it is the row being confirmed, so counting it would make
        // every confirmation lose to itself. On a multi-unit property losing
        // the race now means "the last unit went", not "someone else booked".
        const property = await mgr.getRepository(Property).findOne({
          where: { id: booking.propertyId },
          select: [
            'id',
            'unitsTotal',
            'guestsPerUnit',
            'guestCapacity',
            'minGuestCapacity',
            'numberOfHorses',
          ],
        });

        /*
         * Clamped to the booking's frozen limits, so an over-capacity booking
         * is re-tested only for a genuine lost race and not for the overage it
         * was deliberately allowed. Converted bookings are `request` type and
         * return earlier than this, so today it changes nothing — it is here so
         * that moving or removing that early return cannot silently start
         * auto-refunding every converted booking.
         */
        const capacity = await this.availabilityService.checkCapacity(
          AvailabilityService.capacityOf(property ?? {}),
          AvailabilityService.recheckRequestFor(booking),
          mgr,
        );

        if (!capacity.ok) {
          lostRace = true;
          return;
        }
      }

      // 1. Update booking status
      await mgr.update(Booking, bookingId, {
        status: BookingStatus.confirmed,
        confirmedAt: new Date(),
        // The host is now on the hook for these dates, which is what earns
        // them the non-refundable deposit if the traveler later backs out.
        hostCommitted: true,
        stripeClientSecret: null,
        holdExpiresAt: null,
        paymentStatus: PaymentStatus.succeeded,
        ...(paymentMethod ? { paymentMethod } : {}),
      });

      // 2. Sync the calendar for the booked dates.
      //
      // Only dates whose LAST unit just went get blocked — blocking on the
      // first booking is exactly what made a 10-room property vanish from
      // search after one guest. The booking above is already `confirmed` inside
      // this transaction, so the usage sum sees it.
      if (booking.propertyId && booking.checkInDate && booking.checkOutDate) {
        await this.syncCalendarForRange(
          booking.propertyId,
          booking.checkInDate,
          booking.checkOutDate,
          mgr,
        );
      }
    });

    // The dates were taken while this traveler was paying — refund and bail out
    // instead of confirming a double booking.
    if (lostRace) {
      await this.handleConfirmConflict(booking);
      return;
    }

    this.logger.log(`Booking ${bookingId} confirmed`);

    // Notify both parties (instant booking is now confirmed). Never let a
    // notification failure surface to the Stripe webhook — it's best-effort.
    await this.sendBookingConfirmationNotifications(booking);
  }

  /**
   * A paid instant booking that lost the availability race at confirm time:
   * someone else already holds the dates. Refund the traveler in full. If the
   * refund itself fails, park the booking as `disputed` for manual review
   * rather than recording a refund that never happened (mirrors the cancel
   * flows' failure handling).
   */
  private async handleConfirmConflict(booking: Booking): Promise<void> {
    let refundedCents = 0;
    let stripeFailed = false;

    if (booking.stripePaymentIntentId) {
      try {
        await this.refundBookingPayment(booking);
        refundedCents = booking.totalCents;
      } catch (err) {
        this.logger.error(
          `Conflict refund failed for booking ${booking.id} — needs manual review`,
          err,
        );
        stripeFailed = true;
      }
    }

    if (stripeFailed) {
      await this.bookingRepo.update(booking.id, {
        status: BookingStatus.disputed,
        paymentStatus: PaymentStatus.succeeded,
        refundAmountCents: 0,
        holdExpiresAt: null,
        cancelReason:
          'Dates booked by another traveler — auto-refund failed, needs manual review',
      });
      this.logger.warn(
        `Booking ${booking.id} flagged disputed — confirm-conflict refund failed`,
      );
      return;
    }

    await this.bookingRepo.update(booking.id, {
      status: BookingStatus.cancelled,
      cancelledAt: new Date(),
      cancelledBy: CancelledBy.system,
      cancelReason:
        'Dates were booked by another traveler — payment auto-refunded',
      paymentStatus: PaymentStatus.refunded,
      refundAmountCents: refundedCents,
      holdExpiresAt: null,
    });
    await this.applySettlement(this.bookingRepo.manager, booking.id);
    this.logger.warn(
      `Booking ${booking.id} lost the availability race — traveler refunded ${refundedCents} cents`,
    );

    // Best-effort: let the traveler know their charge was reversed.
    const updated = await this.bookingRepo.findOne({
      where: { id: booking.id },
    });
    if (updated) {
      await this.sendBookingCancellationNotifications(
        updated,
        refundedCents,
        'host',
      );
    }
  }

  // ─── RELEASE HOLD (traveler backed out of checkout) ─────────────────────────

  /**
   * Proactively releases a `pending` hold when the traveler leaves the Stripe
   * checkout (hits back / closes the sheet), instead of waiting for the hold to
   * expire or the cleanup cron to run. Frees the dates immediately. Idempotent
   * and safe: only the owning traveler can release, and only an unpaid pending
   * hold — a booking that already paid is left untouched for the webhook/cron.
   */
  async releaseHold(
    travelerId: string,
    bookingId: string,
  ): Promise<{ released: boolean }> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.travelerId !== travelerId)
      throw new ForbiddenException('Not your booking');

    // Already resolved (paid, cancelled, expired, …) — nothing to release.
    if (booking.status !== BookingStatus.pending) {
      return { released: false };
    }
    this.assertNotPendingCartItem(booking);

    // Void the uncaptured PaymentIntent best-effort. Guard against the traveler
    // having paid at the exact moment they backed out: never cancel a PI that
    // already succeeded — leave it for the webhook/cron to confirm.
    if (booking.stripePaymentIntentId) {
      try {
        const pi = await this.stripeService.retrievePaymentIntent(
          booking.stripePaymentIntentId,
        );
        if (pi.status === 'succeeded' || pi.status === 'processing') {
          this.logger.warn(
            `Hold release for booking ${bookingId} ignored — payment is ${pi.status}`,
          );
          return { released: false };
        }
        await this.stripeService.cancelPaymentIntent(
          booking.stripePaymentIntentId,
        );
      } catch (err: any) {
        this.logger.warn(
          `Could not void PI on hold release for booking ${bookingId}: ${err.message}`,
        );
      }
    }

    await this.bookingRepo.update(bookingId, {
      status: BookingStatus.cancelled,
      cancelledAt: new Date(),
      cancelledBy: CancelledBy.traveler,
      cancelReason: 'Hold released — traveler left checkout',
      paymentStatus: PaymentStatus.failed,
      holdExpiresAt: null,
    });
    this.logger.log(
      `Hold released for booking ${bookingId} by traveler ${travelerId}`,
    );
    return { released: true };
  }

  // ─── HOST APPROVE / DECLINE (request-to-book) ──────────────────────────────

  /**
   * Authorizes an action on a host-owned booking. The property owner always
   * passes; an accepted co-host of that owner does too, so co-hosts can manage
   * (approve / decline / cancel) the host's bookings on their behalf.
   */
  private async assertCanManageHostBooking(
    actingUserId: string,
    booking: Booking,
  ): Promise<void> {
    if (booking.hostId && booking.hostId === actingUserId) return;
    if (
      booking.hostId &&
      (await this.coHostsService.isActiveCoHostOf(actingUserId, booking.hostId))
    ) {
      return;
    }
    throw new ForbiddenException('Not your property');
  }

  /**
   * Approving deliberately does NOT re-check capacity. The booking has held its
   * inventory since it reached `awaiting_host` (see `HOLDS_INVENTORY_SQL`), so
   * it cannot overdraw by being confirmed.
   *
   * If a re-check is ever added here it MUST go through
   * `AvailabilityService.recheckRequestFor`. A booking auto-converted because
   * the party exceeds the host's maximum fails a plain `checkCapacity` by
   * construction — that overage is the very thing being approved — so a naive
   * check would make those bookings impossible to accept.
   */
  /** The listing owner's ID check, which gates approving requests. Insurance never does. */
  async isHostIdVerified(
    ownerId: string | null | undefined,
    manager?: EntityManager,
  ): Promise<boolean> {
    if (!ownerId) return false;
    const repo = manager ? manager.getRepository(User) : this.userRepo;
    const owner = await repo.findOne({
      where: { id: ownerId },
      select: ['id', 'idVerified'],
    });
    return Boolean(owner?.idVerified);
  }

  async hostApprove(
    actingUserId: string,
    bookingId: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    await this.assertCanManageHostBooking(actingUserId, booking);
    if (booking.status !== BookingStatus.awaiting_host) {
      throw new BadRequestException(
        `Cannot approve a booking with status "${booking.status}"`,
      );
    }
    if (booking.bookingType !== BookingType.request) {
      throw new BadRequestException(
        'This booking is not a request-type booking',
      );
    }
    // Listings go live before verification; accepting money does not.
    if (!(await this.isHostIdVerified(booking.hostId))) {
      throw new ForbiddenException(
        'Verify your ID to accept this request. Upload it in your host profile and we will review it right away.',
      );
    }

    // Confirm the PaymentIntent capture (already created, just update status)
    await this.bookingRepo.update(bookingId, {
      status: BookingStatus.confirmed,
      confirmedAt: new Date(),
      hostApprovedAt: new Date(),
      // Approving is the moment the host commits. Before this, a traveler who
      // backs out owes them nothing.
      hostCommitted: true,
      stripeClientSecret: null,
      hostApprovalStatus: HostApprovalStatus.approved,
    });

    // Block dates
    await this.blockDatesForBooking(booking);

    // Request-to-book is now confirmed — notify both parties.
    await this.sendBookingConfirmationNotifications(booking, 'approved');

    const updated = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    return this.toResponseDto(updated!);
  }

  async hostDecline(
    actingUserId: string,
    bookingId: string,
    reason?: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    await this.assertCanManageHostBooking(actingUserId, booking);
    if (booking.status !== BookingStatus.awaiting_host) {
      throw new BadRequestException(
        `Cannot decline a booking with status "${booking.status}"`,
      );
    }

    // Cancel the Stripe PaymentIntent (full refund)
    //
    // `refundAmountCents` is tracked here rather than assumed: a PI voided
    // before capture refunded nothing (there was nothing to refund), while a
    // captured one refunded the lot. Recording 0 for both — which this method
    // did until the settlement engine arrived — reads downstream as "the
    // platform kept everything" and would credit RideJoy a service fee on a
    // decline whose entire purpose is to make the traveler whole.
    let refundAmountCents = 0;
    let paymentStatus: PaymentStatus = PaymentStatus.failed;

    if (booking.stripePaymentIntentId) {
      try {
        const pi = await this.stripeService.retrievePaymentIntent(
          booking.stripePaymentIntentId,
        );
        if (
          pi.status === 'requires_payment_method' ||
          pi.status === 'requires_confirmation' ||
          pi.status === 'requires_action'
        ) {
          await this.stripeService.cancelPaymentIntent(
            booking.stripePaymentIntentId,
          );
        } else if (pi.status === 'succeeded') {
          await this.refundBookingPayment(booking);
          refundAmountCents = booking.totalCents;
          paymentStatus = PaymentStatus.refunded;
        }
      } catch (err) {
        this.logger.error(
          `Failed to cancel/refund PaymentIntent for booking ${bookingId}`,
          err,
        );
      }
    }

    await this.bookingRepo.update(bookingId, {
      status: BookingStatus.cancelled,
      cancelledAt: new Date(),
      cancelledBy: CancelledBy.host,
      cancelReason: reason ?? 'Declined by host',
      hostDeclinedAt: new Date(),
      hostApprovalStatus: HostApprovalStatus.declined,
      paymentStatus,
      refundAmountCents,
    });

    // A decline withholds nothing, but run the settlement anyway so the
    // retained columns are explicitly zeroed rather than left at whatever a
    // previous state wrote.
    await this.applySettlement(this.bookingRepo.manager, bookingId);

    const updated = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    this.logger.log(`Booking ${bookingId} declined by ${actingUserId}`);

    // Reject notice to traveler, host and co-hosts. A declined request-to-book
    // always refunds the traveler in full, so report that refund amount.
    if (updated?.status === BookingStatus.cancelled) {
      const refundedCents =
        updated.paymentStatus === PaymentStatus.refunded
          ? updated.totalCents
          : 0;
      await this.sendBookingCancellationNotifications(
        updated,
        refundedCents,
        'host',
        'declined',
      );
    }

    return this.toResponseDto(updated!);
  }

  // ─── HOST CANCEL (confirmed booking → full refund) ──────────────────────────

  /**
   * Lets a host cancel a booking on their own property. Unlike a traveler
   * cancellation (which applies the listing's cancellation policy), a host
   * cancellation ALWAYS issues a full refund to the traveler. Calendar dates
   * are released and both parties are notified by email.
   */
  async hostCancel(
    actingUserId: string,
    bookingId: string,
    reason?: string,
  ): Promise<BookingResponseDto> {
    const cancellableStatuses: BookingStatus[] = [
      BookingStatus.pending,
      BookingStatus.awaiting_host,
      BookingStatus.confirmed,
    ];

    let refundedCents = 0;

    // Lock the booking row so a host-cancel and a concurrent traveler-cancel
    // can't both pass the status check and double-refund.
    await this.dataSource.transaction(async (manager) => {
      const bookingRepo = manager.getRepository(Booking);

      const booking = await bookingRepo
        .createQueryBuilder('booking')
        .setLock('pessimistic_write')
        .where('booking.id = :id', { id: bookingId })
        .getOne();

      if (!booking) throw new NotFoundException('Booking not found');
      await this.assertCanManageHostBooking(actingUserId, booking);
      if (!cancellableStatuses.includes(booking.status)) {
        throw new BadRequestException(
          `Cannot cancel a booking with status "${booking.status}"`,
        );
      }
      this.assertNotPendingCartItem(booking);

      let refundAmountCents = 0;
      let newPaymentStatus: PaymentStatus = PaymentStatus.failed;
      let stripeFailed = false;

      if (booking.stripePaymentIntentId) {
        try {
          const pi = await this.stripeService.retrievePaymentIntent(
            booking.stripePaymentIntentId,
          );

          if (
            [
              'requires_payment_method',
              'requires_confirmation',
              'requires_action',
              'processing',
            ].includes(pi.status)
          ) {
            // Payment not yet captured — cancel the PI; traveler was never charged
            await this.stripeService.cancelPaymentIntent(
              booking.stripePaymentIntentId,
            );
            newPaymentStatus = PaymentStatus.failed;
          } else if (pi.status === 'succeeded') {
            // Host cancellation → ALWAYS a full refund, regardless of timing/policy
            await this.refundBookingPayment(booking);
            refundAmountCents = booking.totalCents;
            newPaymentStatus = PaymentStatus.refunded;
          }
        } catch (err) {
          this.logger.error(
            `Stripe full refund failed for host-cancelled booking ${bookingId}`,
            err,
          );
          stripeFailed = true;
        }
      }

      if (stripeFailed) {
        // Refund didn't go through — park as disputed for manual review rather
        // than recording a refund that never happened.
        await bookingRepo.update(bookingId, {
          status: BookingStatus.disputed,
          paymentStatus: PaymentStatus.succeeded,
          refundAmountCents: 0,
          cancelReason: `Host cancel — refund failed, needs manual review (reason: ${reason ?? 'Cancelled by host'})`,
        });
        this.logger.warn(
          `Booking ${bookingId} flagged disputed — host-cancel refund failed`,
        );
        return;
      }

      await bookingRepo.update(bookingId, {
        status: BookingStatus.cancelled,
        cancelledAt: new Date(),
        cancelledBy: CancelledBy.host,
        cancelReason: reason ?? 'Cancelled by host',
        paymentStatus: newPaymentStatus,
        refundAmountCents,
      });

      // Zeroes the retained columns: a host cancel withholds nothing.
      await this.applySettlement(manager, bookingId);

      // Release any dates that were blocked when the booking was confirmed.
      if (booking.status === BookingStatus.confirmed) {
        await this.unblockDatesForBooking(booking, manager);
      }

      refundedCents = refundAmountCents;
      this.logger.log(
        `Booking ${bookingId} cancelled by host-side user ${actingUserId} — full refund ${refundAmountCents} cents (${newPaymentStatus})`,
      );
    });

    const updated = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });

    // Best-effort notification to both parties (only when the cancel actually
    // went through — a disputed booking stays "disputed", not "cancelled").
    if (updated?.status === BookingStatus.cancelled) {
      await this.sendBookingCancellationNotifications(
        updated,
        refundedCents,
        'host',
      );
    }

    return this.toResponseDto(updated!);
  }

  // ─── CANCEL BOOKING (traveler) ──────────────────────────────────────────────

  async cancelBooking(
    travelerId: string,
    bookingId: string,
    reason?: string,
  ): Promise<BookingResponseDto> {
    const cancellableStatuses: BookingStatus[] = [
      BookingStatus.pending,
      BookingStatus.awaiting_host,
      BookingStatus.confirmed,
    ];

    // Lock the booking row for the entire flow so two concurrent cancel
    // requests can't both pass the status check and double-refund. The second
    // request blocks here until the first commits, then sees "cancelled" below.
    let refundedCents = 0;
    // Set when the listing has a custom policy: the booking is cancelled but
    // the refund amount is left to an admin, so no money has moved yet.
    let adjudicationPending = false;
    await this.dataSource.transaction(async (manager) => {
      const bookingRepo = manager.getRepository(Booking);
      const propertyRepo = manager.getRepository(Property);

      const booking = await bookingRepo
        .createQueryBuilder('booking')
        .setLock('pessimistic_write')
        .where('booking.id = :id', { id: bookingId })
        .getOne();

      if (!booking) throw new NotFoundException('Booking not found');
      if (booking.travelerId !== travelerId)
        throw new ForbiddenException('Not your booking');
      if (!cancellableStatuses.includes(booking.status)) {
        throw new BadRequestException(
          `Cannot cancel a booking with status "${booking.status}"`,
        );
      }
      this.assertNotPendingCartItem(booking);

      let refundAmountCents = 0;
      let newPaymentStatus: PaymentStatus = PaymentStatus.failed;
      let stripeFailed = false;

      if (booking.stripePaymentIntentId) {
        try {
          const pi = await this.stripeService.retrievePaymentIntent(
            booking.stripePaymentIntentId,
          );

          if (
            [
              'requires_payment_method',
              'requires_confirmation',
              'requires_action',
              'processing',
            ].includes(pi.status)
          ) {
            // Payment not yet captured — cancel the PI; traveler was never charged
            await this.stripeService.cancelPaymentIntent(
              booking.stripePaymentIntentId,
            );
            newPaymentStatus = PaymentStatus.failed;
          } else if (pi.status === 'succeeded') {
            // Payment captured — apply listing cancellation policy
            const property = booking.propertyId
              ? await propertyRepo.findOne({
                  where: { id: booking.propertyId },
                })
              : null;

            // No live policy rows are loaded on purpose: this booking is
            // judged by the snapshot it was taken under, never by whatever the
            // host has had approved since. A booking taken before snapshots
            // existed has none and falls back to the listing's own preset —
            // the same answer it would have got before this feature.
            const outcome = property
              ? this.resolveSettlement(booking, {
                  listingPolicy: null,
                  listingPreset: property.cancellationPreset ?? null,
                  rules: property.rules ?? null,
                  hostPolicy: null,
                  hostPreset: null,
                })
              : // no property record → full refund as safe default
                {
                  refundCents: booking.totalCents,
                  hostRetainedCents: 0,
                  platformRetainedCents: 0,
                  requiresAdjudication: false,
                  matchedTier: null,
                };
            refundAmountCents = outcome.refundCents;

            if (outcome.requiresAdjudication) {
              // Custom policy: the tier ladder is a suggestion, not a payout.
              // Deliberately call NO Stripe API here — the money stays with
              // the platform until an admin settles it via
              // POST /admin/refund-adjudications/:id/decide. That also keeps
              // this branch free of a network call inside the transaction.
              await this.openRefundAdjudication(manager, booking, outcome, {
                cancelledBy: 'traveler',
                reason: reason ?? 'Cancelled by traveler',
              });
              adjudicationPending = true;
              refundAmountCents = 0;
              newPaymentStatus = PaymentStatus.succeeded;
            } else if (refundAmountCents > 0) {
              const isFullRefund = refundAmountCents >= booking.totalCents;
              await this.refundBookingPayment(
                booking,
                isFullRefund ? undefined : refundAmountCents,
              );
              newPaymentStatus = isFullRefund
                ? PaymentStatus.refunded
                : PaymentStatus.partial_refund;
            } else {
              // Policy window has passed and no deposit — no refund issued
              newPaymentStatus = PaymentStatus.succeeded;
            }
          }
        } catch (err) {
          /*
           * This catch exists for Stripe — a provider failure parks the booking
           * as `disputed` and carries on. A DATABASE error must never take that
           * path. Postgres aborts the whole transaction on a failed statement,
           * so continuing to the `bookingRepo.update` below only produces
           * `25P02 current transaction is aborted`, which masks the real fault
           * and returns a meaningless 500 to the traveler.
           *
           * That is not hypothetical: `openRefundAdjudication` above writes to
           * the database inside this try, and a constraint violation there was
           * being reported as a Stripe failure.
           *
           * Rethrow so the transaction rolls back and the true error surfaces.
           */
          if (err instanceof QueryFailedError) {
            this.logger.error(
              `Database error while cancelling booking ${bookingId} — rolling back`,
              err,
            );
            throw err;
          }
          this.logger.error(
            `Stripe cancel/refund failed for booking ${bookingId}`,
            err,
          );
          stripeFailed = true;
        }
      }

      if (stripeFailed) {
        // Don't record a refund that never happened. Park the booking in
        // "disputed" so it surfaces for manual review/retry; the traveler's
        // money is still with the platform, so paymentStatus stays succeeded.
        await bookingRepo.update(bookingId, {
          status: BookingStatus.disputed,
          paymentStatus: PaymentStatus.succeeded,
          refundAmountCents: 0,
          cancelReason: `Refund failed — needs manual review (requested: ${reason ?? 'Cancelled by traveler'})`,
        });
        this.logger.warn(
          `Booking ${bookingId} flagged disputed — Stripe refund failed, manual review required`,
        );
        return;
      }

      await bookingRepo.update(bookingId, {
        status: BookingStatus.cancelled,
        cancelledAt: new Date(),
        cancelledBy: CancelledBy.traveler,
        cancelReason: reason ?? 'Cancelled by traveler',
        paymentStatus: newPaymentStatus,
        refundAmountCents,
      });

      // Divide whatever was NOT refunded. Runs after the update above so it
      // reads the committed row, and no-ops when an adjudication is still open.
      await this.applySettlement(manager, bookingId);

      // Unblock calendar dates so the property is available for new bookings.
      // Only confirmed bookings had dates blocked in the first place.
      if (booking.status === BookingStatus.confirmed) {
        await this.unblockDatesForBooking(booking, manager);
      }

      refundedCents = refundAmountCents;
      this.logger.log(
        adjudicationPending
          ? `Booking ${bookingId} cancelled by traveler ${travelerId} — refund held for admin review (custom policy)`
          : `Booking ${bookingId} cancelled by traveler ${travelerId} — refund: ${refundAmountCents} cents (${newPaymentStatus})`,
      );
    });

    const updated = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });

    // Best-effort cancellation notice to both parties (email + SMS). Only when
    // the cancel actually went through — a disputed booking isn't "cancelled".
    if (updated?.status === BookingStatus.cancelled) {
      await this.sendBookingCancellationNotifications(
        updated,
        refundedCents,
        'traveler',
        'cancelled',
        adjudicationPending,
      );
    }

    const dto = this.toResponseDto(updated!);
    // The flag from inside the transaction, not a re-read: this response is
    // what the cancel screen renders, and it must not say "no refund" for a
    // booking whose refund was just queued for an admin.
    if (adjudicationPending) dto.refundStatus = RefundStatus.pending_review;
    return dto;
  }

  /**
   * Records that a cancelled booking needs an admin refund decision.
   *
   * A plain insert in the caller's transaction — no Stripe, no external call —
   * so it cannot fail the cancellation it accompanies. The row carries its own
   * copy of the policy and the totals so the admin queue is self-contained and
   * never has to re-derive what the engine saw at cancel time.
   */
  private async openRefundAdjudication(
    manager: EntityManager,
    booking: Booking,
    outcome: ReturnType<typeof computeRefundCents>,
    context: { cancelledBy: 'traveler' | 'host' | 'system'; reason: string },
  ): Promise<void> {
    const repo = manager.getRepository(BookingRefundAdjudication);
    await repo.save(
      repo.create({
        bookingId: booking.id,
        policyId: booking.cancellationPolicyId ?? null,
        policySnapshot: booking.cancellationPolicySnapshot ?? {},
        totalCents: booking.totalCents,
        suggestedRefundCents: outcome.refundCents,
        daysUntilCheckIn: daysUntilCheckIn(booking.checkInDate!),
        cancelledBy: context.cancelledBy,
        cancelReason: context.reason,
        status: RefundAdjudicationStatus.pending,
      }),
    );
    this.logger.log(
      `Refund adjudication opened for booking ${booking.id} — suggested ${outcome.refundCents} cents`,
    );
  }

  // ─── PAYMENT PROCESSING (webhook) ───────────────────────────────────────────

  /**
   * BNPL is asynchronous: after the traveler finishes the lender's flow Stripe
   * reports `payment_intent.processing`, and `succeeded` can follow minutes
   * later. Two things have to happen in that gap.
   *
   * First, record `processing` so nothing reads the booking as unpaid — ops can
   * see the charge is in flight rather than abandoned.
   *
   * Second, extend the soft hold. The hold is only 10 minutes and the traveler
   * has just spent longer than that off-site with Affirm; without this the dates
   * are free while a loan is being funded for them, and the traveler ends up in
   * the lost-race refund path for a stay they successfully financed.
   */
  async markPaymentProcessing(
    bookingId: string,
    paymentMethod?: string | null,
  ): Promise<void> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) {
      this.logger.warn(`Webhook: booking ${bookingId} not found (processing)`);
      return;
    }
    // A late `processing` must never walk back a settled or cancelled booking.
    if (booking.paymentStatus !== PaymentStatus.pending) return;

    await this.bookingRepo.update(bookingId, {
      paymentStatus: PaymentStatus.processing,
      holdExpiresAt: new Date(Date.now() + PROCESSING_HOLD_MS),
      ...(paymentMethod ? { paymentMethod } : {}),
    });
    this.logger.log(
      `Booking ${bookingId} payment processing (${paymentMethod ?? 'unknown method'}) — hold extended`,
    );
  }

  // ─── PAYMENT FAILED (webhook) ───────────────────────────────────────────────

  async handlePaymentFailed(bookingId: string): Promise<void> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) return;
    if (booking.status === BookingStatus.cancelled) return;

    await this.bookingRepo.update(bookingId, {
      status: BookingStatus.cancelled,
      cancelledAt: new Date(),
      cancelReason: 'Payment failed',
      paymentStatus: PaymentStatus.failed,
    });
    this.logger.warn(`Booking ${bookingId} cancelled due to payment failure`);
  }

  // ─── REFUND FAILED (webhook) ────────────────────────────────────────────────

  /**
   * Handles an asynchronous refund failure. Stripe accepts most refunds as
   * "pending" and can flip them to "failed"/"canceled" days later (closed card,
   * bank rejection). When that happens the money is back with the platform but
   * the booking still reads as refunded — so we flag it "disputed" for manual
   * review and reset the recorded refund, mirroring the sync-failure path.
   * Matched to the booking via the refund's parent PaymentIntent.
   */
  async handleRefundFailed(
    paymentIntentId: string,
    refundStatus: string,
    // From the Refund's metadata. A cart's bookings share one PaymentIntent,
    // so the PaymentIntent alone can't say which booking's refund bounced.
    bookingId?: string | null,
  ): Promise<void> {
    let booking = await this.bookingRepo.findOne({
      where: bookingId
        ? { id: bookingId, stripePaymentIntentId: paymentIntentId }
        : { stripePaymentIntentId: paymentIntentId },
    });
    // A payment-plan refund can come off a later payment's PaymentIntent,
    // which isn't the booking's own; its metadata still names the booking.
    if (!booking && bookingId) {
      const planBooking = await this.bookingRepo.findOne({
        where: { id: bookingId },
      });
      if (planBooking?.paymentPlan) booking = planBooking;
    }
    if (!booking) {
      this.logger.warn(
        `Refund ${refundStatus} webhook — no booking for PaymentIntent ${paymentIntentId}`,
      );
      return;
    }
    if (booking.status === BookingStatus.disputed) return; // idempotent

    await this.bookingRepo.update(booking.id, {
      status: BookingStatus.disputed,
      paymentStatus: PaymentStatus.succeeded, // refund bounced — funds remain with platform
      refundAmountCents: 0,
      cancelReason: `Refund ${refundStatus} after acceptance — needs manual review (was: ${booking.cancelReason ?? 'n/a'})`,
    });
    this.logger.warn(
      `Booking ${booking.id} flagged disputed — Stripe refund ${refundStatus} for PaymentIntent ${paymentIntentId}`,
    );
  }

  // ─── TRAVELER QUERIES ───────────────────────────────────────────────────────

  async getMyBookings(
    travelerId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    data: BookingResponseDto[];
    total: number;
    page: number;
    limit: number;
  }> {
    const skip = (page - 1) * limit;
    // Only show bookings the traveler actually paid for — hides unpaid `pending`
    // carts and `failed`/abandoned bookings the cleanup cron cancelled.
    const [bookings, total] = await this.bookingRepo.findAndCount({
      where: { travelerId, paymentStatus: In(PAID_PAYMENT_STATUSES) },
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    const propertyIds = [
      ...new Set(bookings.map((b) => b.propertyId).filter(Boolean) as string[]),
    ];
    const hostIds = [
      ...new Set(bookings.map((b) => b.hostId).filter(Boolean) as string[]),
    ];
    const [propertyMap, hostMap, reviewedIds, horsesMap] = await Promise.all([
      this.buildPropertyMap(propertyIds),
      this.buildHostMap(hostIds),
      this.reviewedBookingIds(
        travelerId,
        bookings.map((b) => b.id),
      ),
      // The traveler owns these horses, but the booking still has to say which
      // of them are on it — with one id that was unambiguous, with several it
      // is the whole point.
      this.buildBookingHorsesMap(bookings),
    ]);

    return {
      data: await this.applyRefundStatuses(
        bookings.map((b) =>
          this.toResponseDto(
            b,
            undefined,
            propertyMap.get(b.propertyId!),
            hostMap.get(b.hostId!),
            undefined,
            reviewedIds.has(b.id),
            horsesMap.get(b.id),
          ),
        ),
      ),
      total,
      page,
      limit,
    };
  }

  async getBookingById(
    travelerId: string,
    bookingId: string,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.travelerId !== travelerId)
      throw new ForbiddenException('Not your booking');

    const [propertyMap, hostMap, reviewedIds, horsesMap] = await Promise.all([
      this.buildPropertyMap(booking.propertyId ? [booking.propertyId] : []),
      this.buildHostMap(booking.hostId ? [booking.hostId] : []),
      this.reviewedBookingIds(travelerId, [booking.id]),
      this.buildBookingHorsesMap([booking]),
    ]);

    const [dto] = await this.applyRefundStatuses([
      this.toResponseDto(
        booking,
        undefined,
        propertyMap.get(booking.propertyId!),
        hostMap.get(booking.hostId!),
        undefined,
        reviewedIds.has(booking.id),
        horsesMap.get(booking.id),
      ),
    ]);
    return dto;
  }

  /**
   * Pay first, details later: the rider picks which of their saved horses are
   * coming after the booking is paid. Replaces the booking's horse list.
   * Capped at the number of horses they paid for; at least one is required.
   */
  async setBookingHorses(
    travelerId: string,
    bookingId: string,
    savedHorseIds: string[],
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.travelerId !== travelerId)
      throw new ForbiddenException('Not your booking');
    if (
      booking.status === BookingStatus.cancelled ||
      booking.status === BookingStatus.completed
    ) {
      throw new BadRequestException('This trip can no longer be changed.');
    }
    const ids = await this.resolveSavedHorseIds(travelerId, { savedHorseIds });
    if (ids.length === 0) {
      throw new BadRequestException('Pick at least one horse.');
    }
    const paidFor = booking.horseCount ?? 0;
    if (paidFor > 0 && ids.length > paidFor) {
      throw new BadRequestException(
        `This trip is for ${paidFor} ${paidFor === 1 ? 'horse' : 'horses'}.`,
      );
    }
    await this.dataSource.transaction(async (manager) => {
      await manager.delete(BookingHorse, { bookingId: booking.id });
      await manager.insert(
        BookingHorse,
        ids.map((horseId, ordinal) => ({
          bookingId: booking.id,
          horseId,
          ordinal,
        })),
      );
      await manager.update(Booking, { id: booking.id }, {
        savedHorseId: ids[0],
      });
    });
    return this.getBookingById(travelerId, bookingId);
  }

  // ─── HOST QUERIES ───────────────────────────────────────────────────────────

  async getPropertyBookings(
    userId: string,
    propertyId: string,
    page = 1,
    limit = 20,
  ): Promise<{
    data: BookingResponseDto[];
    total: number;
    page: number;
    limit: number;
  }> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    const hostIds = await this.resolveAccessibleHostIds(userId);
    if (!property.ownerId || !hostIds.includes(property.ownerId)) {
      throw new ForbiddenException('Not your property');
    }

    const skip = (page - 1) * limit;
    // Only paid bookings are the host's concern — excludes unpaid `pending`
    // carts and `failed`/abandoned bookings the cleanup cron cancelled.
    const [bookings, total] = await this.bookingRepo.findAndCount({
      where: {
        propertyId,
        hostId: property.ownerId,
        paymentStatus: In(PAID_PAYMENT_STATUSES),
      },
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });
    const travelerIds = [
      ...new Set(bookings.map((b) => b.travelerId).filter(Boolean)),
    ];
    const [propertyMap, travelerMap, horsesMap] = await Promise.all([
      this.buildPropertyMap([property.id]),
      this.buildTravelerMap(travelerIds),
      this.buildBookingHorsesMap(bookings),
    ]);
    return {
      data: await this.applyRefundStatuses(
        bookings.map((b) =>
          this.toResponseDto(
            b,
            undefined,
            propertyMap.get(b.propertyId!),
            undefined,
            travelerMap.get(b.travelerId),
            undefined,
            horsesMap.get(b.id),
          ),
        ),
      ),
      total,
      page,
      limit,
    };
  }

  /**
   * The host ids a user may view/manage bookings for: always themselves, plus
   * any host they are an accepted co-host of. A plain host (co-hosting nobody)
   * resolves to just `[userId]`, so existing host behaviour is unchanged.
   */
  private async resolveAccessibleHostIds(userId: string): Promise<string[]> {
    const managed = await this.coHostsService.getManagedHostIds(userId);
    return [...new Set([userId, ...managed])];
  }

  async getHostBookings(
    userId: string,
    page = 1,
    limit = 20,
    view?: HostBookingsView,
  ): Promise<{
    data: BookingResponseDto[];
    total: number;
    page: number;
    limit: number;
  }> {
    const skip = (page - 1) * limit;
    const hostIds = await this.resolveAccessibleHostIds(userId);
    // Only paid bookings are the host's concern — excludes unpaid `pending`
    // carts and `failed`/abandoned bookings the cleanup cron cancelled.
    const [bookings, total] = view
      ? await this.hostBookingsViewQuery(hostIds, view)
          .skip(skip)
          .take(limit)
          .getManyAndCount()
      : await this.bookingRepo.findAndCount({
          where: { hostId: In(hostIds), paymentStatus: In(PAID_PAYMENT_STATUSES) },
          order: { createdAt: 'DESC' },
          skip,
          take: limit,
        });
    const propertyIds = [
      ...new Set(bookings.map((b) => b.propertyId).filter(Boolean) as string[]),
    ];
    const travelerIds = [
      ...new Set(bookings.map((b) => b.travelerId).filter(Boolean)),
    ];
    const [propertyMap, travelerMap, horsesMap] = await Promise.all([
      this.buildPropertyMap(propertyIds),
      this.buildTravelerMap(travelerIds),
      this.buildBookingHorsesMap(bookings),
    ]);
    return {
      data: await this.applyRefundStatuses(
        bookings.map((b) =>
          this.toResponseDto(
            b,
            undefined,
            propertyMap.get(b.propertyId!),
            undefined,
            travelerMap.get(b.travelerId),
            undefined,
            horsesMap.get(b.id),
          ),
        ),
      ),
      total,
      page,
      limit,
    };
  }

  /**
   * The host's bookings sorted into the tabs the website shows: requests
   * waiting on them, confirmed stays still to come, stays under way, past
   * stays and cancellations. Paid bookings only, like the unfiltered list.
   * Dates are UTC calendar days, as everywhere else in host bookings.
   */
  private hostBookingsViewQuery(hostIds: string[], view: HostBookingsView) {
    const today = new Date().toISOString().slice(0, 10);
    const q = this.bookingRepo
      .createQueryBuilder('b')
      .where('b.hostId IN (:...hostIds)', { hostIds })
      .andWhere('b.paymentStatus IN (:...paid)', { paid: PAID_PAYMENT_STATUSES });
    const end = 'COALESCE(b.check_out_date, b.check_in_date)';
    switch (view) {
      case 'requests':
        return q
          .andWhere('b.status = :s', { s: BookingStatus.awaiting_host })
          .orderBy('b.hostResponseDeadline', 'ASC', 'NULLS LAST');
      case 'upcoming':
        return q
          .andWhere('b.status = :s', { s: BookingStatus.confirmed })
          .andWhere('b.check_in_date > :today', { today })
          .orderBy('b.checkInDate', 'ASC');
      case 'current':
        return q
          .andWhere('b.status = :s', { s: BookingStatus.confirmed })
          .andWhere('b.check_in_date <= :today', { today })
          .andWhere(`(${end} > :today OR (b.is_day_use = true AND b.check_in_date = :today))`, { today })
          .orderBy('b.checkOutDate', 'ASC', 'NULLS FIRST');
      case 'past':
        return q
          .andWhere(
            `(b.status = :done OR (b.status = :conf AND ${end} <= :today AND NOT (b.is_day_use = true AND b.check_in_date = :today)))`,
            { done: BookingStatus.completed, conf: BookingStatus.confirmed, today },
          )
          .orderBy('b.checkInDate', 'DESC');
      case 'cancelled':
        return q
          .andWhere('b.status = :s', { s: BookingStatus.cancelled })
          .orderBy('b.updatedAt', 'DESC');
    }
  }

  /** How many bookings sit in each website tab (for the tab badges). */
  async getHostBookingViewCounts(userId: string): Promise<Record<HostBookingsView, number>> {
    const hostIds = await this.resolveAccessibleHostIds(userId);
    const entries = await Promise.all(
      HOST_BOOKINGS_VIEWS.map(async (v) => [v, await this.hostBookingsViewQuery(hostIds, v).getCount()] as const),
    );
    return Object.fromEntries(entries) as Record<HostBookingsView, number>;
  }

  /**
   * One booking, as its host (or an active co-host) sees it: the rider, their
   * horses, the stay, and what the host earns after RideJoy's host fee.
   */
  async getHostBookingById(
    userId: string,
    bookingId: string,
  ): Promise<BookingResponseDto & { hostEarnings: HostEarningsDto }> {
    const booking = await this.bookingRepo.findOne({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException('Booking not found');
    await this.assertCanManageHostBooking(userId, booking);

    const [propertyMap, travelerMap, horsesMap, fees] = await Promise.all([
      this.buildPropertyMap(booking.propertyId ? [booking.propertyId] : []),
      this.buildTravelerMap([booking.travelerId]),
      this.buildBookingHorsesMap([booking]),
      this.platformSettingsService.getFees(),
    ]);
    const [dto] = await this.applyRefundStatuses([
      this.toResponseDto(
        booking,
        undefined,
        propertyMap.get(booking.propertyId!),
        undefined,
        travelerMap.get(booking.travelerId),
        undefined,
        horsesMap.get(booking.id),
      ),
    ]);
    return { ...dto, hostEarnings: hostEarningsFor(booking.baseAmountCents ?? 0, fees.hostServiceFeePercent) };
  }

  // ─── HOST STATS ─────────────────────────────────────────────────────────────

  async getHostStats(userId: string): Promise<HostStatsResponseDto> {
    const toInt = (val?: string) => parseInt(val ?? '0', 10);
    const hostIds = await this.resolveAccessibleHostIds(userId);

    // 1. Overall counts + earnings in one query, grouped by status
    const statusRows = await this.bookingRepo
      .createQueryBuilder('b')
      .select('b.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(b.total_cents), 0)', 'sumCents')
      .where('b.hostId IN (:...hostIds)', { hostIds })
      // Count only bookings that were actually paid — abandoned/failed carts
      // must not inflate the cancelled count.
      .andWhere('b.payment_status IN (:...paid)', {
        paid: PAID_PAYMENT_STATUSES,
      })
      .groupBy('b.status')
      .getRawMany<{ status: string; count: string; sumCents: string }>();

    const byStatus = new Map(statusRows.map((r) => [r.status, r]));

    const totalEarningsCents = toInt(
      byStatus.get(BookingStatus.completed)?.sumCents,
    );

    // 1b. Last month's earnings — completed bookings whose stay ended in the
    // previous calendar month (checkout date is when the host earns).
    const now = new Date();
    const firstOfThisMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const firstOfLastMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
    );
    const lastMonthStart = firstOfLastMonth.toISOString().split('T')[0];
    const lastMonthEnd = firstOfThisMonth.toISOString().split('T')[0];

    const lastMonthRow = await this.bookingRepo
      .createQueryBuilder('b')
      .select('COALESCE(SUM(b.total_cents), 0)', 'sumCents')
      .where('b.hostId IN (:...hostIds)', { hostIds })
      .andWhere('b.status = :status', { status: BookingStatus.completed })
      .andWhere('CAST(b.checkOutDate AS DATE) >= :start', {
        start: lastMonthStart,
      })
      .andWhere('CAST(b.checkOutDate AS DATE) < :end', { end: lastMonthEnd })
      .getRawOne<{ sumCents: string }>();

    const lastMonthEarningsCents = toInt(lastMonthRow?.sumCents);
    const totalBooked =
      toInt(byStatus.get(BookingStatus.confirmed)?.count) +
      toInt(byStatus.get(BookingStatus.completed)?.count);
    const totalCancelled = toInt(byStatus.get(BookingStatus.cancelled)?.count);
    // Only paid requests awaiting host approval count as "pending" for the host.
    // Unpaid `pending` carts aren't the host's concern.
    const totalPending = toInt(
      byStatus.get(BookingStatus.awaiting_host)?.count,
    );

    // 2. Per-property breakdown — group by propertyId + status, join property title
    const propRows = await this.bookingRepo
      .createQueryBuilder('b')
      .leftJoin(Property, 'p', 'p.id = b.property_id')
      .select('b.propertyId', 'propertyId')
      .addSelect('p.title', 'title')
      .addSelect('b.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(b.total_cents), 0)', 'sumCents')
      .where('b.hostId IN (:...hostIds)', { hostIds })
      .andWhere('b.property_id IS NOT NULL')
      .andWhere('b.payment_status IN (:...paid)', {
        paid: PAID_PAYMENT_STATUSES,
      })
      .groupBy('b.propertyId')
      .addGroupBy('p.title')
      .addGroupBy('b.status')
      .getRawMany<{
        propertyId: string;
        title: string | null;
        status: string;
        count: string;
        sumCents: string;
      }>();

    // Aggregate per-property rows into a map
    const propMap = new Map<string, PropertyStatDto>();
    for (const row of propRows) {
      if (!propMap.has(row.propertyId)) {
        propMap.set(row.propertyId, {
          propertyId: row.propertyId,
          title: row.title ?? null,
          totalEarnings: '0.00',
          totalEarningsCents: 0,
          totalBooked: 0,
          totalCancelled: 0,
          totalPending: 0,
        });
      }
      const stat = propMap.get(row.propertyId)!;
      const cnt = toInt(row.count);
      const cents = toInt(row.sumCents);
      switch (row.status) {
        case BookingStatus.completed:
          stat.totalEarningsCents += cents;
          stat.totalBooked += cnt;
          break;
        case BookingStatus.confirmed:
          stat.totalBooked += cnt;
          break;
        case BookingStatus.cancelled:
          stat.totalCancelled += cnt;
          break;
        case BookingStatus.awaiting_host:
          stat.totalPending += cnt;
          break;
      }
    }

    for (const stat of propMap.values()) {
      stat.totalEarnings = (stat.totalEarningsCents / 100).toFixed(2);
    }

    return {
      totalEarnings: (totalEarningsCents / 100).toFixed(2),
      totalEarningsCents,
      lastMonthEarnings: (lastMonthEarningsCents / 100).toFixed(2),
      lastMonthEarningsCents,
      totalBooked,
      totalCancelled,
      totalPending,
      perProperty: Array.from(propMap.values()),
    };
  }

  // ─── HOST GUEST STATUS ──────────────────────────────────────────────────────

  /**
   * Everything the host's dashboard shows about stays, in one round trip:
   * who arrives and leaves today, how many riders and horses are staying now,
   * confirmed arrivals over the next two weeks, and requests waiting on the
   * host (soonest deadline first). Dates are UTC calendar days, the same basis
   * as getHostGuestStatus.
   */
  async getHostDashboardStays(userId: string): Promise<{
    arrivingToday: BookingResponseDto[];
    leavingToday: BookingResponseDto[];
    stayingNow: { riders: number; horses: number };
    upcoming: BookingResponseDto[];
    requests: BookingResponseDto[];
  }> {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const inTwoWeeks = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 14),
    )
      .toISOString()
      .slice(0, 10);
    const hostIds = await this.resolveAccessibleHostIds(userId);
    const base = () =>
      this.bookingRepo
        .createQueryBuilder('b')
        .where('b.hostId IN (:...hostIds)', { hostIds });

    const [arriving, leaving, staying, upcoming, requests] = await Promise.all([
      base()
        .andWhere('b.status = :s', { s: BookingStatus.confirmed })
        .andWhere('CAST(b.checkInDate AS DATE) = :today', { today })
        .orderBy('b.checkInDate', 'ASC')
        .take(20)
        .getMany(),
      base()
        .andWhere('b.status IN (:...s)', {
          s: [BookingStatus.confirmed, BookingStatus.completed],
        })
        .andWhere('CAST(b.checkOutDate AS DATE) = :today', { today })
        .andWhere('CAST(b.checkInDate AS DATE) < :today', { today })
        .take(20)
        .getMany(),
      base()
        .andWhere('b.status = :s', { s: BookingStatus.confirmed })
        .andWhere('CAST(b.checkInDate AS DATE) <= :today', { today })
        .andWhere('CAST(b.checkOutDate AS DATE) > :today', { today })
        .getMany(),
      base()
        .andWhere('b.status = :s', { s: BookingStatus.confirmed })
        .andWhere('CAST(b.checkInDate AS DATE) > :today', { today })
        .andWhere('CAST(b.checkInDate AS DATE) <= :end', { end: inTwoWeeks })
        .orderBy('b.checkInDate', 'ASC')
        .take(8)
        .getMany(),
      base()
        .andWhere('b.status = :s', { s: BookingStatus.awaiting_host })
        .orderBy('b.hostResponseDeadline', 'ASC', 'NULLS LAST')
        .take(6)
        .getMany(),
    ]);

    const all = [...arriving, ...leaving, ...upcoming, ...requests];
    const propertyIds = [
      ...new Set(all.map((b) => b.propertyId).filter(Boolean) as string[]),
    ];
    const travelerIds = [...new Set(all.map((b) => b.travelerId).filter(Boolean))];
    const [propertyMap, travelerMap, horsesMap] = await Promise.all([
      this.buildPropertyMap(propertyIds),
      this.buildTravelerMap(travelerIds),
      this.buildBookingHorsesMap(all),
    ]);
    const dto = (b: Booking) =>
      this.toResponseDto(
        b,
        undefined,
        propertyMap.get(b.propertyId!),
        undefined,
        travelerMap.get(b.travelerId),
        undefined,
        horsesMap.get(b.id),
      );

    return {
      arrivingToday: arriving.map(dto),
      leavingToday: leaving.map(dto),
      stayingNow: {
        riders: staying.reduce((n, b) => n + Math.max(1, b.guestCount ?? 1), 0),
        horses: staying.reduce((n, b) => n + (b.horseCount ?? 0), 0),
      },
      upcoming: upcoming.map(dto),
      requests: requests.map(dto),
    };
  }

  async getHostGuestStatus(userId: string): Promise<{
    arriving: BookingResponseDto[];
    in_stay: BookingResponseDto[];
    checked_out: BookingResponseDto[];
  }> {
    const todayStr = new Date().toISOString().split('T')[0];
    const hostIds = await this.resolveAccessibleHostIds(userId);

    const [arriving, in_stay, checked_out] = await Promise.all([
      // Arriving today
      this.bookingRepo
        .createQueryBuilder('b')
        .where('b.hostId IN (:...hostIds)', { hostIds })
        .andWhere('b.status = :status', { status: BookingStatus.confirmed })
        .andWhere('CAST(b.checkInDate AS DATE) = :today', { today: todayStr })
        .orderBy('b.checkInDate', 'ASC')
        .getMany(),

      // Currently in stay
      this.bookingRepo
        .createQueryBuilder('b')
        .where('b.hostId IN (:...hostIds)', { hostIds })
        .andWhere('b.status = :status', { status: BookingStatus.confirmed })
        .andWhere('CAST(b.checkInDate AS DATE) < :today', { today: todayStr })
        .andWhere('CAST(b.checkOutDate AS DATE) > :today', { today: todayStr })
        .orderBy('b.checkOutDate', 'ASC')
        .getMany(),

      // Checked out
      this.bookingRepo
        .createQueryBuilder('b')
        .where('b.hostId IN (:...hostIds)', { hostIds })
        .andWhere(
          '(b.status = :completed OR (b.status = :confirmed AND CAST(b.checkOutDate AS DATE) <= :today))',
          {
            completed: BookingStatus.completed,
            confirmed: BookingStatus.confirmed,
            today: todayStr,
          },
        )
        .orderBy('b.checkOutDate', 'DESC')
        .getMany(),
    ]);

    const allBookings = [...arriving, ...in_stay, ...checked_out];
    const propertyIds = [
      ...new Set(
        allBookings.map((b) => b.propertyId).filter(Boolean) as string[],
      ),
    ];
    const travelerIds = [
      ...new Set(allBookings.map((b) => b.travelerId).filter(Boolean)),
    ];
    const [propertyMap, travelerMap, horsesMap] = await Promise.all([
      this.buildPropertyMap(propertyIds),
      this.buildTravelerMap(travelerIds),
      this.buildBookingHorsesMap(allBookings),
    ]);

    return {
      arriving: arriving.map((b) =>
        this.toResponseDto(
          b,
          undefined,
          propertyMap.get(b.propertyId!),
          undefined,
          travelerMap.get(b.travelerId),
          undefined,
          horsesMap.get(b.id),
        ),
      ),
      in_stay: in_stay.map((b) =>
        this.toResponseDto(
          b,
          undefined,
          propertyMap.get(b.propertyId!),
          undefined,
          travelerMap.get(b.travelerId),
          undefined,
          horsesMap.get(b.id),
        ),
      ),
      checked_out: checked_out.map((b) =>
        this.toResponseDto(
          b,
          undefined,
          propertyMap.get(b.propertyId!),
          undefined,
          travelerMap.get(b.travelerId),
          undefined,
          horsesMap.get(b.id),
        ),
      ),
    };
  }

  // ─── PRICE QUOTE (no booking created) ──────────────────────────────────────

  async getPriceQuote(
    propertyId: string,
    checkIn: string,
    checkOut: string,
    party: { guests?: number; adults?: number; children?: number } = {},
  ) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId, status: 'active' },
    });
    if (!property) throw new NotFoundException('Property not found');

    // Same rule as `initiateBooking`, through the same helper — a quote that
    // rejected dates checkout accepts (or the reverse) is worse than no quote.
    const stay = normalizeStayRange(checkIn, checkOut, {
      allowDayUse: allowsDayUse(property),
      allowMultiDay: allowsMultiDayExperience(property),
      maxDays: maxExperienceDaysOf(property),
    });
    if (!stay.ok) throw new BadRequestException(stay.reason);

    const { nights, isDayUse } = stay;
    // A day experience is charged once per day it spans, not per night —
    // `nights` is already the real day-count whether this is a single day, a
    // multi-day experience, or an ordinary stay.
    const units = nights;
    const pricePerNight = this.getBaseRate(property, party);
    const baseAmountCents = Math.round(pricePerNight * units * 100);
    // Traveler service fee comes from the admin-configurable platform settings.
    const { travelerServiceFeePercent } =
      await this.platformSettingsService.getFees();
    const serviceFeesCents = Math.round(
      baseAmountCents * (travelerServiceFeePercent / 100),
    );
    const totalCents = baseAmountCents + serviceFeesCents;

    return {
      propertyId,
      checkIn,
      // Echo the traveler's own dates — the internal `+1 day` never leaves here.
      checkOut,
      isDayUse,
      nights: isDayUse ? 0 : nights,
      days: units,
      pricePerNight,
      baseAmountCents,
      baseAmount: (baseAmountCents / 100).toFixed(2),
      serviceFeesCents,
      serviceFees: (serviceFeesCents / 100).toFixed(2),
      totalCents,
      total: (totalCents / 100).toFixed(2),
      currency: this.currency,
      serviceFeePercent: travelerServiceFeePercent,
    };
  }

  // ─── BOOKING CONFIRMATION EMAILS ───────────────────────────────────────────

  /**
   * Notifies the traveler and host that a booking is confirmed, via both email
   * and SMS. Best-effort: a missing email/phone or a send failure is logged and
   * swallowed so it never breaks the booking flow.
   */
  async sendBookingConfirmationNotifications(
    booking: Booking,
    // A request-to-book that the host just accepted is "approved" to the
    // traveler; an instant booking is simply "confirmed". Both open the trip
    // detail, but the app distinguishes them.
    travelerEvent: 'confirmed' | 'approved' = 'confirmed',
  ): Promise<void> {
    try {
      const [traveler, host, property] = await Promise.all([
        booking.travelerId
          ? this.userRepo.findOne({ where: { id: booking.travelerId } })
          : null,
        booking.hostId
          ? this.userRepo.findOne({ where: { id: booking.hostId } })
          : null,
        booking.propertyId
          ? this.propertyRepo.findOne({ where: { id: booking.propertyId } })
          : null,
      ]);

      const base = this.buildBookingEmailBase(booking, property);
      const travelerName = this.displayName(traveler) ?? 'A traveler';
      const hostName = this.displayName(host) ?? 'your host';

      // Drop a system message into the traveler↔host thread so the chat reads as
      // one timeline of the stay. Creates the thread if they never messaged.
      await this.messagingService.postBookingSystemMessage(
        booking,
        `Booking confirmed for ${base.propertyTitle} · ${base.checkInDate} → ${base.checkOutDate} · ${base.guestCount} guest${base.guestCount === 1 ? '' : 's'}.`,
        await this.bookingChatPhotoUrls(booking.propertyId),
      );

      if (traveler?.email) {
        await this.emailService
          .sendBookingConfirmationToTraveler(traveler.email, {
            ...base,
            counterpartyName: hostName,
            viewUrl: `${this.frontendUrl}/trips/${booking.id}`,
          })
          .catch((e) =>
            this.logger.error(
              `Traveler confirmation email failed for booking ${booking.id}`,
              e,
            ),
          );
      }

      if (traveler?.phone) {
        await this.twilioService.sendSms(
          traveler.phone,
          `RideJoy: Your booking at ${base.propertyTitle} is confirmed! ` +
            `${this.formatStayLine(base)}, ` +
            `total ${base.totalFormatted}. Host: ${hostName}.`,
        );
      }

      if (booking.travelerId) {
        await this.pushService.sendToUser(booking.travelerId, {
          title:
            travelerEvent === 'approved'
              ? 'Booking approved 🎉'
              : 'Booking confirmed 🎉',
          body:
            travelerEvent === 'approved'
              ? `${hostName} approved your stay at ${base.propertyTitle} (${base.checkInDate} → ${base.checkOutDate}).`
              : `Your stay at ${base.propertyTitle} (${base.checkInDate} → ${base.checkOutDate}) is confirmed.`,
          data: travelerBookingPushData(travelerEvent, booking.id),
          channel: PushChannel.bookings,
        });
      }

      // The host and every accepted co-host get the same new-booking notice.
      const sms =
        `RideJoy: New booking! ${travelerName} booked ${base.propertyTitle} for ` +
        `${this.formatStayLine(base)}, ` +
        `${base.guestCount} guest${base.guestCount === 1 ? '' : 's'}. Total ${base.totalFormatted}.`;

      const notifyHostSide = async (recipient: {
        id?: string | null;
        email?: string | null;
        phone?: string | null;
      }) => {
        if (recipient.email) {
          await this.emailService
            .sendBookingConfirmationToHost(recipient.email, {
              ...base,
              counterpartyName: travelerName,
              viewUrl: `${this.frontendUrl}/host/bookings/${booking.id}`,
            })
            .catch((e) =>
              this.logger.error(
                `Host confirmation email failed for booking ${booking.id}`,
                e,
              ),
            );
        }
        if (recipient.phone) {
          await this.twilioService
            .sendSms(recipient.phone, sms)
            .catch((e) =>
              this.logger.error(
                `Host confirmation SMS failed for booking ${booking.id}`,
                e,
              ),
            );
        }
        if (recipient.id) {
          await this.pushService.sendToUser(recipient.id, {
            title: 'New booking 🏕️',
            body: `${travelerName} booked ${base.propertyTitle} for ${base.checkInDate} → ${base.checkOutDate}.`,
            data: hostBookingPushData('confirmed', booking.id),
            channel: PushChannel.bookings,
          });
        }
      };

      if (host) await notifyHostSide(host);
      for (const coHost of await this.getCoHostRecipients(booking.hostId)) {
        await notifyHostSide(coHost);
      }
    } catch (err) {
      this.logger.error(
        `Booking confirmation notifications failed for booking ${booking.id}`,
        err,
      );
    }
  }

  /**
   * Notifies the host (and every accepted co-host) that a new request-to-book is
   * waiting for their approval — sent once payment succeeds and the booking
   * moves to `awaiting_host`. Best-effort via push, SMS and email, mirroring the
   * confirmation/cancellation notifiers: a missing contact or a send failure is
   * logged and swallowed so it never breaks the payment webhook.
   */
  async sendBookingRequestNotifications(booking: Booking): Promise<void> {
    try {
      const [traveler, host, property] = await Promise.all([
        booking.travelerId
          ? this.userRepo.findOne({ where: { id: booking.travelerId } })
          : null,
        booking.hostId
          ? this.userRepo.findOne({ where: { id: booking.hostId } })
          : null,
        booking.propertyId
          ? this.propertyRepo.findOne({ where: { id: booking.propertyId } })
          : null,
      ]);

      const base = this.buildBookingEmailBase(booking, property);
      const travelerName = this.displayName(traveler) ?? 'A traveler';
      const viewUrl = `${this.frontendUrl}/host/bookings/${booking.id}`;

      /*
       * When the booking became a request only because the party is bigger
       * than the host's own maximum, that IS the decision they are being asked
       * to make. It leads every channel — a host approving "6 guests" without
       * being told their listing says 4 is being asked to agree to something
       * they cannot see.
       */
      const overage = booking.capacityOverage;
      const overLine = overage
        ? `⚠️ Over your listed capacity — ${overage.summary}. Approve only if you can make room.`
        : null;

      // How long the host has before the request auto-cancels and refunds.
      const deadlineLine = booking.hostResponseDeadline
        ? `Respond by ${booking.hostResponseDeadline.toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZone: 'UTC',
            timeZoneName: 'short',
          })} or it will be cancelled and refunded automatically.`
        : null;

      await this.messagingService.postBookingSystemMessage(
        booking,
        `Booking request sent for ${base.propertyTitle} · ${base.checkInDate} → ${base.checkOutDate}. Awaiting host approval.` +
          (overLine ? ` ${overLine}` : ''),
      );

      const sms =
        `RideJoy: New booking request! ${travelerName} wants to book ${base.propertyTitle} for ` +
        `${this.formatStayLine(base)}, ` +
        `${base.guestCount} guest${base.guestCount === 1 ? '' : 's'}.` +
        (overLine ? ` ${overLine}` : '') +
        (host && !host.idVerified
          ? ' Verify your ID in the app to accept it.'
          : ' Approve or decline in the app.') +
        (deadlineLine ? ` ${deadlineLine}` : '');

      const emailHtml =
        `<p>${travelerName} has requested to book <strong>${base.propertyTitle}</strong>.</p>` +
        `<p>${this.formatStayLine(base)} · ` +
        `${base.guestCount} guest${base.guestCount === 1 ? '' : 's'} · Total ${base.totalFormatted}</p>` +
        (overLine ? `<p><strong>${overLine}</strong></p>` : '') +
        `<p>This request is waiting for your answer. The rider can't plan the trip until you reply.</p>` +
        `<p><a href="${viewUrl}" style="display:inline-block;background:#ff5857;color:#ffffff;font-weight:700;padding:14px 28px;border-radius:999px;text-decoration:none">Review the request</a></p>` +
        (host && !host.idVerified
          ? '<p><strong>Verify your ID in the RideJoy app to accept it.</strong> Upload it in your host profile and we will review it right away.</p>'
          : '') +
        (deadlineLine ? `<p>${deadlineLine}</p>` : '');

      const notifyHostSide = async (recipient: {
        id?: string | null;
        email?: string | null;
        phone?: string | null;
      }) => {
        if (recipient.email) {
          await this.emailService
            .sendEmail(
              recipient.email,
              `Action needed: ${travelerName} wants to book ${base.propertyTitle}`,
              emailHtml,
            )
            .catch((e) =>
              this.logger.error(
                `Host request email failed for booking ${booking.id}`,
                e,
              ),
            );
        }
        if (recipient.phone) {
          await this.twilioService
            .sendSms(recipient.phone, sms)
            .catch((e) =>
              this.logger.error(
                `Host request SMS failed for booking ${booking.id}`,
                e,
              ),
            );
        }
        if (recipient.id) {
          await this.pushService.sendToUser(recipient.id, {
            title: 'New booking request 📩',
            body: overage
              ? `${overage.summary}. ${travelerName} requested ${base.propertyTitle} for ${base.checkInDate} → ${base.checkOutDate}.`
              : `${travelerName} requested ${base.propertyTitle} for ${base.checkInDate} → ${base.checkOutDate}. Approve or decline.`,
            data: hostBookingPushData('request', booking.id),
            channel: PushChannel.bookings,
          });
        }
      };

      if (host) await notifyHostSide(host);
      for (const coHost of await this.getCoHostRecipients(booking.hostId)) {
        await notifyHostSide(coHost);
      }
    } catch (err) {
      this.logger.error(
        `Booking request notifications failed for booking ${booking.id}`,
        err,
      );
    }
  }

  /**
   * Notifies the traveler and host that a booking was cancelled, via both email
   * and SMS, including any refund amount. `cancelledBy` controls the wording so
   * each party knows who cancelled. Best-effort, same as the confirmations.
   */
  async sendBookingCancellationNotifications(
    booking: Booking,
    refundAmountCents: number,
    cancelledBy: 'host' | 'traveler',
    // A host rejecting a pending request is a "declined" booking to the
    // traveler, not a cancellation of a stay they thought they had.
    travelerEvent: 'cancelled' | 'declined' = 'cancelled',
    /**
     * The listing has a custom policy, so the refund is awaiting an admin
     * decision and no money has moved. Suppresses every "refunded" claim in
     * the emails, SMS and system message.
     */
    refundPending = false,
  ): Promise<void> {
    try {
      const [traveler, host, property] = await Promise.all([
        booking.travelerId
          ? this.userRepo.findOne({ where: { id: booking.travelerId } })
          : null,
        booking.hostId
          ? this.userRepo.findOne({ where: { id: booking.hostId } })
          : null,
        booking.propertyId
          ? this.propertyRepo.findOne({ where: { id: booking.propertyId } })
          : null,
      ]);

      const base = this.buildBookingEmailBase(booking, property);
      const refundFormatted =
        !refundPending && refundAmountCents > 0
          ? this.formatMoney(refundAmountCents, booking.currency)
          : null;
      const isFullRefund =
        refundAmountCents > 0 && refundAmountCents >= booking.totalCents;
      const travelerName = this.displayName(traveler) ?? 'A traveler';
      const hostName = this.displayName(host) ?? 'your host';
      const dateRange = `${base.checkInDate} → ${base.checkOutDate}`;

      await this.messagingService.postBookingSystemMessage(
        booking,
        `Booking at ${base.propertyTitle} (${dateRange}) was cancelled by the ${cancelledBy}.` +
          (refundPending
            ? " The refund is being reviewed against this listing's cancellation policy."
            : refundFormatted
              ? ` Refund of ${refundFormatted} issued.`
              : ''),
      );

      if (traveler?.email) {
        const data: BookingCancellationEmailData = {
          ...base,
          counterpartyName: hostName,
          cancelledBy,
          refundFormatted,
          isFullRefund,
          refundPending,
          viewUrl: `${this.frontendUrl}/trips/${booking.id}`,
        };
        await this.emailService
          .sendBookingCancellationToTraveler(traveler.email, data)
          .catch((e) =>
            this.logger.error(
              `Traveler cancellation email failed for booking ${booking.id}`,
              e,
            ),
          );
      }

      if (traveler?.phone) {
        const lead =
          cancelledBy === 'host'
            ? `Your booking at ${base.propertyTitle} (${dateRange}) has been cancelled by ${hostName}.`
            : `Your booking at ${base.propertyTitle} (${dateRange}) has been cancelled.`;
        const refundLine = refundFormatted
          ? ` A refund of ${refundFormatted} has been issued (5–10 business days).`
          : '';
        await this.twilioService.sendSms(
          traveler.phone,
          `RideJoy: ${lead}${refundLine}`,
        );
      }

      if (booking.travelerId) {
        const pushLead =
          travelerEvent === 'declined'
            ? `${hostName} declined your request for ${base.propertyTitle} (${dateRange}).`
            : cancelledBy === 'host'
              ? `Your booking at ${base.propertyTitle} (${dateRange}) was cancelled by ${hostName}.`
              : `Your booking at ${base.propertyTitle} (${dateRange}) was cancelled.`;
        await this.pushService.sendToUser(booking.travelerId, {
          title:
            travelerEvent === 'declined'
              ? 'Booking request declined'
              : 'Booking cancelled',
          body: refundFormatted
            ? `${pushLead} Refund of ${refundFormatted} issued.`
            : pushLead,
          data: travelerBookingPushData(travelerEvent, booking.id),
          channel: PushChannel.bookings,
        });
      }

      // The host and every accepted co-host get the same cancellation notice.
      const hostData: BookingCancellationEmailData = {
        ...base,
        counterpartyName: travelerName,
        cancelledBy,
        refundFormatted,
        isFullRefund,
        refundPending,
        viewUrl: `${this.frontendUrl}/host/bookings/${booking.id}`,
      };
      const hostSms =
        cancelledBy === 'host'
          ? `The booking from ${travelerName} at ${base.propertyTitle} (${dateRange}) has been cancelled.` +
            (refundPending
              ? " The traveler's refund is under review."
              : refundFormatted
                ? ` A refund of ${refundFormatted} was issued to the traveler.`
                : '')
          : `${travelerName} cancelled their booking at ${base.propertyTitle} (${dateRange}).`;

      const notifyHostSide = async (recipient: {
        id?: string | null;
        email?: string | null;
        phone?: string | null;
      }) => {
        if (recipient.email) {
          await this.emailService
            .sendBookingCancellationToHost(recipient.email, hostData)
            .catch((e) =>
              this.logger.error(
                `Host cancellation email failed for booking ${booking.id}`,
                e,
              ),
            );
        }
        if (recipient.phone) {
          await this.twilioService
            .sendSms(recipient.phone, `RideJoy: ${hostSms}`)
            .catch((e) =>
              this.logger.error(
                `Host cancellation SMS failed for booking ${booking.id}`,
                e,
              ),
            );
        }
        if (recipient.id) {
          await this.pushService.sendToUser(recipient.id, {
            title: 'Booking cancelled',
            body: hostSms,
            data: hostBookingPushData('cancelled', booking.id),
            channel: PushChannel.bookings,
          });
        }
      };

      if (host) await notifyHostSide(host);
      for (const coHost of await this.getCoHostRecipients(booking.hostId)) {
        await notifyHostSide(coHost);
      }
    } catch (err) {
      this.logger.error(
        `Booking cancellation notifications failed for booking ${booking.id}`,
        err,
      );
    }
  }

  /**
   * Tells the traveler the outcome after an admin settles an adjudicated
   * refund — the message the "your refund is being reviewed" email promised.
   *
   * Reuses the cancellation template with the decided amount, so the copy and
   * formatting stay in one place. Best-effort by contract: the refund has
   * already been issued by the time this runs, so the caller treats a failure
   * here as a logging concern, not a failed decision.
   */
  async sendRefundSettledNotification(
    bookingId: string,
    refundAmountCents: number,
  ): Promise<void> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) return;

    await this.sendBookingCancellationNotifications(
      booking,
      refundAmountCents,
      'traveler',
      'cancelled',
      false,
    );
  }

  /**
   * Loads the email/phone of every accepted co-host for a host. Best-effort:
   * a lookup failure is logged and treated as "no co-hosts" so it never breaks
   * the primary host/traveler notifications.
   */
  private async getCoHostRecipients(
    hostId: string | null,
  ): Promise<
    Array<{ id: string; email: string | null; phone: string | null }>
  > {
    if (!hostId) return [];
    try {
      const coHosts = await this.coHostsService.getActiveCoHostUsers(hostId);
      return coHosts.map((u) => ({
        id: u.id,
        email: u.email ?? null,
        phone: u.phone ?? null,
      }));
    } catch (err) {
      this.logger.error(
        `Failed to load co-host recipients for host ${hostId}`,
        err,
      );
      return [];
    }
  }

  /**
   * Public listing photos to post under the confirmation message — cover first,
   * then the host's own ordering. Best-effort: photos are decoration on top of
   * the confirmation, so a lookup failure yields none rather than an error.
   */
  private async bookingChatPhotoUrls(
    propertyId: string | null | undefined,
  ): Promise<string[]> {
    if (!propertyId) return [];
    try {
      const rows = await this.propertyMediaRepo.find({
        where: { propertyId, mediaType: 'photo', isPublic: true },
        order: { isCover: 'DESC', displayOrder: 'ASC', createdAt: 'ASC' },
        take: BOOKING_CHAT_PHOTO_LIMIT,
      });
      return rows.map((r) => r.url);
    } catch (err) {
      this.logger.error(
        `Failed to load chat photos for property ${propertyId}`,
        err,
      );
      return [];
    }
  }

  private buildBookingEmailBase(
    booking: Booking,
    property: Property | null,
  ): Omit<BookingEmailData, 'counterpartyName' | 'viewUrl'> {
    const propertyTitle = property?.title ?? 'your booking';
    const propertyLocation = property
      ? [property.city, property.state].filter(Boolean).join(', ') || null
      : null;
    const isDayUse = booking.isDayUse ?? false;
    const days = this.nightsBetween(booking.checkInDate, booking.checkOutDate);
    // `booking.checkOutDate` is the internal +1-day storage form on a day-use
    // booking — the real last day occupied is one day before it. An ordinary
    // stay's checkout date needs no adjustment.
    const checkOutDate =
      isDayUse && booking.checkOutDate
        ? this.formatDate(
            new Date(
              new Date(booking.checkOutDate).getTime() - 24 * 60 * 60 * 1000,
            )
              .toISOString()
              .slice(0, 10),
          )
        : this.formatDate(booking.checkOutDate);
    return {
      propertyTitle,
      propertyLocation,
      checkInDate: this.formatDate(booking.checkInDate),
      checkOutDate,
      nights: days,
      days,
      isDayUse,
      guestCount: booking.guestCount,
      horseCount: booking.horseCount,
      totalFormatted: this.formatMoney(booking.totalCents, booking.currency),
      bookingId: booking.id,
    };
  }

  private displayName(user: User | null): string | null {
    return resolveDisplayName(user);
  }

  private nightsBetween(
    checkIn: string | null,
    checkOut: string | null,
  ): number {
    if (!checkIn || !checkOut) return 0;
    const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
    return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
  }

  /**
   * The one-line stay summary every booking SMS and the request email print.
   *
   * A day experience is a single date, so it reads "23 Sep 2026 (1 day)" —
   * printing its stored check-out would show the traveler a day they never
   * booked.
   */
  private formatStayLine(
    base: Pick<BookingEmailData, 'checkInDate' | 'checkOutDate' | 'nights'> & {
      isDayUse?: boolean;
      days?: number;
    },
  ): string {
    if (base.isDayUse) {
      const days = base.days ?? 1;
      return days > 1
        ? `${base.checkInDate} → ${base.checkOutDate} (${days} days)`
        : `${base.checkInDate} (1 day)`;
    }
    return `${base.checkInDate} → ${base.checkOutDate} (${base.nights} night${
      base.nights === 1 ? '' : 's'
    })`;
  }

  private formatDate(value: string | null): string {
    if (!value) return '—';
    const date = new Date(value);
    if (isNaN(date.getTime())) return value;
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }

  private formatMoney(cents: number, currency: string | null): string {
    const amount = (cents ?? 0) / 100;
    const code = (currency || 'usd').toUpperCase();
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: code,
      }).format(amount);
    } catch {
      return `${amount.toFixed(2)} ${code}`;
    }
  }

  // ─── HELPERS ────────────────────────────────────────────────────────────────

  async buildPropertyMap(
    propertyIds: string[],
  ): Promise<Map<string, PropertySnapshotDto>> {
    if (!propertyIds.length) return new Map();

    const [properties, mediaRows] = await Promise.all([
      this.propertyRepo.findBy({ id: In(propertyIds) }),
      this.propertyMediaRepo.find({
        where: { propertyId: In(propertyIds) },
        order: { displayOrder: 'ASC' },
      }),
    ]);

    const mediaByProperty = new Map<string, PropertyMedia[]>();
    for (const m of mediaRows) {
      if (!mediaByProperty.has(m.propertyId))
        mediaByProperty.set(m.propertyId, []);
      mediaByProperty.get(m.propertyId)!.push(m);
    }

    const map = new Map<string, PropertySnapshotDto>();
    for (const p of properties) {
      const photos = (mediaByProperty.get(p.id) ?? []).map((m) => ({
        url: m.url,
        isCover: m.isCover,
        displayOrder: m.displayOrder,
        mediaType: m.mediaType,
      }));
      map.set(p.id, {
        id: p.id,
        title: p.title,
        address: p.address,
        city: p.city,
        state: p.state,
        zipcode: p.zipcode,
        country: p.country,
        latitude: p.latitude,
        longitude: p.longitude,
        propertyType: p.propertyType,
        photos,
      });
    }
    return map;
  }

  /**
   * Resolves the saved horses for a page of bookings in one query, so a host's
   * inbox never fires one lookup per row. Ids that no longer resolve — the
   * traveler deleted the horse after booking — are simply absent from the map,
   * and those bookings report `horse: null`.
   */
  private async buildHorseMap(
    horseIds: string[],
  ): Promise<Map<string, HorseSnapshotDto>> {
    const map = new Map<string, HorseSnapshotDto>();
    if (!horseIds.length) return map;

    const found = await loadHorsesByIds(this.dataSource, horseIds);
    for (const [id, { horse }] of found) {
      map.set(id, normalizeHorse(horse));
    }
    return map;
  }

  /**
   * The saved horses a booking request is attaching, in the traveler's order.
   *
   * `savedHorseIds` is the list; `savedHorseId` is accepted as a one-element
   * form so clients that predate multi-horse keep working. Ownership is checked
   * here — it never was before, which let a booking name a horse belonging to
   * someone else and, through the horse-by-id endpoint's booking-based
   * visibility rule, expose it to this booking's host.
   */
  async resolveSavedHorseIds(
    travelerId: string,
    dto: Pick<CreateBookingDto, 'savedHorseIds' | 'savedHorseId'>,
  ): Promise<string[]> {
    const requested =
      dto.savedHorseIds && dto.savedHorseIds.length > 0
        ? dto.savedHorseIds
        : dto.savedHorseId
          ? [dto.savedHorseId]
          : [];
    // Selecting the same horse twice is a client slip, not two horses.
    const ids = [...new Set(requested)];
    if (ids.length === 0) return [];

    const found = await loadHorsesByIds(this.dataSource, ids);

    const missing = ids.filter((id) => !found.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        `Unknown saved horse: ${missing.join(', ')}`,
      );
    }

    const notTheirs = ids.filter(
      (id) => found.get(id)?.ownerUserId !== travelerId,
    );
    if (notTheirs.length > 0) {
      throw new BadRequestException(
        `You can only book your own saved horses: ${notTheirs.join(', ')}`,
      );
    }

    return ids;
  }

  /**
   * Resolves the horses for a page of bookings in two queries — the join rows,
   * then every referenced horse at once.
   *
   * Falls back to `bookings.saved_horse_id` for a booking with no join rows, so
   * a row written before the backfill (or by a code path that has not been
   * updated) still shows its horse rather than silently reading as none.
   */
  async buildBookingHorsesMap(
    bookings: Booking[],
  ): Promise<Map<string, HorseSnapshotDto[]>> {
    const map = new Map<string, HorseSnapshotDto[]>();
    if (!bookings.length) return map;

    const bookingIds = bookings.map((b) => b.id);
    const links = await this.dataSource.getRepository(BookingHorse).find({
      where: { bookingId: In(bookingIds) },
      order: { ordinal: 'ASC' },
    });

    const idsByBooking = new Map<string, string[]>();
    for (const link of links) {
      const list = idsByBooking.get(link.bookingId) ?? [];
      list.push(link.horseId);
      idsByBooking.set(link.bookingId, list);
    }
    for (const booking of bookings) {
      if (!idsByBooking.has(booking.id) && booking.savedHorseId) {
        idsByBooking.set(booking.id, [booking.savedHorseId]);
      }
    }

    const allIds = [...new Set([...idsByBooking.values()].flat())];
    const horseMap = await this.buildHorseMap(allIds);

    for (const [bookingId, horseIds] of idsByBooking) {
      map.set(
        bookingId,
        // A horse deleted from the profile drops out rather than appearing as a
        // null hole in the list.
        horseIds
          .map((id) => horseMap.get(id))
          .filter((h): h is HorseSnapshotDto => !!h),
      );
    }
    return map;
  }

  private async buildTravelerMap(
    travelerIds: string[],
  ): Promise<Map<string, TravelerSnapshotDto>> {
    if (!travelerIds.length) return new Map();

    const [users, ratingRows] = await Promise.all([
      this.userRepo.findBy({ id: In(travelerIds) }),
      // Published host→traveler reviews, same basis as GET /users/:id/reviews/summary.
      this.reviewRepo
        .createQueryBuilder('r')
        .select('r.recipient_id', 'recipientId')
        .addSelect('AVG(r.rating)', 'average')
        .addSelect('COUNT(*)', 'count')
        .where('r.recipient_id IN (:...ids)', { ids: travelerIds })
        .andWhere("r.status = 'published'")
        .groupBy('r.recipient_id')
        .getRawMany<{ recipientId: string; average: string; count: string }>(),
    ]);
    const ratingByTraveler = new Map(
      ratingRows.map((r) => [
        r.recipientId,
        {
          averageRating: Math.round(Number(r.average) * 10) / 10,
          reviewCount: Number(r.count),
        },
      ]),
    );

    const map = new Map<string, TravelerSnapshotDto>();
    for (const u of users) {
      const rating = ratingByTraveler.get(u.id);
      map.set(u.id, {
        id: u.id,
        firstName: u.firstName ?? null,
        lastName: u.lastName ?? null,
        preferredName: u.preferredName ?? null,
        profilePhotoUrl: u.profilePhotoUrl ?? null,
        idVerified: u.idVerified,
        memberSince: u.createdAt?.toISOString() ?? null,
        averageRating: rating?.averageRating ?? 0,
        reviewCount: rating?.reviewCount ?? 0,
      });
    }
    return map;
  }

  private async buildHostMap(
    hostIds: string[],
  ): Promise<Map<string, HostSnapshotDto>> {
    if (!hostIds.length) return new Map();

    const [hosts, businessIdByHost] = await Promise.all([
      this.userRepo.findBy({ id: In(hostIds) }),
      this.buildHostBusinessIdMap(hostIds),
    ]);
    const map = new Map<string, HostSnapshotDto>();
    for (const h of hosts) {
      map.set(h.id, {
        id: h.id,
        firstName: h.firstName ?? null,
        lastName: h.lastName ?? null,
        preferredName: h.preferredName ?? null,
        profilePhotoUrl: h.profilePhotoUrl ?? null,
        idVerified: h.idVerified,
        hostSince: h.hostSince?.toISOString() ?? null,
        businessId: businessIdByHost.get(h.id) ?? null,
      });
    }
    return map;
  }

  /**
   * Business profile id per host — returned whenever a `business_profiles` row
   * exists, with no verification gate. Deliberately unlike the listing detail
   * and public host-profile endpoints, which only surface the id once the
   * insurance is approved AND the owner is ID-verified.
   *
   * The consequence is that this id can point at a business that is NOT
   * publicly visible, so GET /traveler/businesses/:id/listings will answer 404
   * for it. Callers must handle that; a non-null value here is not a promise
   * that the business page will load.
   *
   * A host still missing from the map has no `business_profiles` row at all —
   * which is the normal state for a host created by an admin or one who went
   * through the business-host endpoint, since only a completed host-onboarding
   * form submission writes that table.
   *
   * One query for the whole page, so a booking list costs no extra round-trip
   * per host.
   */
  private async buildHostBusinessIdMap(
    hostIds: string[],
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (!hostIds.length) return map;

    const rows = await this.businessProfileRepo.find({
      where: { userId: In(hostIds) },
      select: ['id', 'userId'],
    });

    for (const bp of rows) map.set(bp.userId, bp.id);
    return map;
  }

  // ─── CANCELLATION POLICY CALCULATOR ─────────────────────────────────────────

  /**
   * The cancellation terms in force for a listing right now, in the shape
   * `cancellation-policy.ts` reads back.
   *
   * Falls back to the preset in `properties.rules` whenever the listing has
   * no approved custom policy, which is every listing that never opted in.
   */
  private async buildPolicySnapshot(
    manager: EntityManager,
    property: Property,
  ): Promise<Record<string, unknown>> {
    const { sources, source } = await this.loadPolicyContext(manager, property);
    const effective = resolveEffectivePolicy(null, sources);

    return {
      ...effective,
      // Which rung of the chain won, so the admin adjudication screen can say
      // whether these terms came from the listing or the host's account.
      source,
      capturedAt: new Date().toISOString(),
    };
  }

  /**
   * Loads both levels of the policy chain for a property.
   *
   * The listing's frozen pointer is accepted in `approved` OR `superseded`
   * state — a listing stays pointed at the version it was created under even
   * after the host approves a newer one, and that older row is legitimately
   * the terms in force for it. Only `rejected` disqualifies. The host default,
   * by contrast, must be currently `approved`.
   */
  private async loadPolicyContext(
    manager: EntityManager,
    property: Property,
  ): Promise<{
    sources: PolicySources;
    source: 'listing' | 'host' | 'legacy';
  }> {
    const sources = await this.cancellationPolicies.loadSources(
      property,
      manager,
    );

    const rules = (property.rules as Record<string, unknown>) ?? {};
    const source: 'listing' | 'host' | 'legacy' =
      sources.listingPolicy || sources.listingPreset
        ? 'listing'
        : rules['cancellationPolicy']
          ? 'legacy'
          : 'host';

    return { sources, source };
  }

  /**
   * Cents the traveler should be refunded under the listing's cancellation
   * policy and non-refundable deposit setting.
   *
   * The logic lives in `./cancellation-policy` so the admin adjudication
   * service can compute the same number without reaching into this service.
   * This wrapper is the preset-era signature, kept for the call sites that
   * only ever deal with presets; callers that must distinguish a custom policy
   * (and therefore hold the money for review) use `resolveBookingRefund`.
   */
  private calculateRefundAmountCents(
    booking: Booking,
    property: Property,
  ): number {
    return this.resolveBookingRefund(booking, {
      listingPolicy: null,
      listingPreset: property.cancellationPreset ?? null,
      rules: property.rules ?? null,
      hostPolicy: null,
      hostPreset: null,
    }).refundCents;
  }

  /**
   * Full refund outcome for a booking: the amount, and whether an admin has to
   * sign off before it moves.
   *
   * A booking taken since snapshots existed answers entirely from its own
   * snapshot, so `listing` and `host` are only consulted for older bookings —
   * which is why passing nulls for them never changes a modern booking's
   * answer.
   */
  private resolveBookingRefund(
    booking: Booking,
    sources: PolicySources | null,
  ): ReturnType<typeof computeRefundCents> {
    const policy = resolveEffectivePolicy(
      booking.cancellationPolicySnapshot ?? null,
      sources,
    );
    const days = daysUntilCheckIn(booking.checkInDate!);
    return computeRefundCents(policy, booking.totalCents, days);
  }

  /**
   * What the traveler would get back if they cancelled this booking now.
   *
   * Answers through `resolveSettlement` — the same function the cancel itself
   * calls — so the number shown in the confirm dialog is the number that gets
   * paid. A preview computed any other way drifts the first time a rule changes.
   */
  async previewCancellation(
    travelerId: string,
    bookingId: string,
  ): Promise<CancellationPreviewDto> {
    const booking = await this.bookingRepo.findOne({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.travelerId !== travelerId) {
      throw new ForbiddenException('You can only preview your own bookings');
    }

    const cancellable: BookingStatus[] = [
      BookingStatus.pending,
      BookingStatus.awaiting_host,
      BookingStatus.confirmed,
    ];
    if (!cancellable.includes(booking.status)) {
      throw new BadRequestException(
        `Cannot cancel a booking with status "${booking.status}"`,
      );
    }

    // Nothing captured yet — the hold is simply released and no money has ever
    // left the traveler.
    if (!PAID_PAYMENT_STATUSES.includes(booking.paymentStatus)) {
      return {
        bookingId,
        cancellable: true,
        paidCents: booking.totalCents,
        refundCents: 0,
        depositWithheldCents: 0,
        serviceFeeWithheldCents: 0,
        requiresAdminReview: false,
        currency: booking.currency,
        summary: 'You have not been charged — cancelling releases your hold.',
      };
    }

    const property = booking.propertyId
      ? await this.propertyRepo.findOne({ where: { id: booking.propertyId } })
      : null;

    const sources = property
      ? {
          listingPolicy: null,
          listingPreset: property.cancellationPreset ?? null,
          rules: property.rules ?? null,
          hostPolicy: null,
          hostPreset: null,
        }
      : null;
    const described = describePolicy(
      resolveEffectivePolicy(
        booking.cancellationPolicySnapshot ?? null,
        sources,
      ),
    );
    const settlement = sources
      ? this.resolveSettlement(booking, sources)
      : {
          refundCents: booking.totalCents,
          hostRetainedCents: 0,
          platformRetainedCents: 0,
          requiresAdjudication: false,
          matchedTier: null,
        };

    return {
      bookingId,
      cancellable: true,
      paidCents: booking.totalCents,
      refundCents: settlement.refundCents,
      depositWithheldCents: settlement.hostRetainedCents,
      serviceFeeWithheldCents: settlement.platformRetainedCents,
      requiresAdminReview: settlement.requiresAdjudication,
      currency: booking.currency,
      summary: this.summarizeSettlement(booking, settlement),
      policyLabel: described.label,
      policyLines: described.lines,
    };
  }

  /** One plain sentence explaining the preview, for the confirm dialog. */
  private summarizeSettlement(
    booking: Booking,
    settlement: Settlement,
  ): string {
    const money = (cents: number) =>
      this.formatMoney(cents, booking.currency);

    if (settlement.requiresAdjudication) {
      return `This listing has a custom cancellation policy, so your refund is reviewed by RideJoy before it is sent. Based on the policy you would get about ${money(settlement.refundCents)} back.`;
    }

    const parts: string[] = [];
    if (settlement.hostRetainedCents > 0) {
      parts.push(`${money(settlement.hostRetainedCents)} goes to your host`);
    }
    if (settlement.platformRetainedCents > 0) {
      parts.push(
        `${money(settlement.platformRetainedCents)} is the RideJoy service fee`,
      );
    }

    if (parts.length === 0) {
      return `You would be refunded ${money(settlement.refundCents)} in full.`;
    }
    return `You would be refunded ${money(settlement.refundCents)} of ${money(booking.totalCents)} — ${parts.join(', and ')}.`;
  }

  /**
   * Whether `rawCode` is a promo code this traveler can still use. Returns the
   * normalized code, or null when none was entered.
   *
   * A code is good for one booking per traveler: any earlier booking that
   * carries it and wasn't abandoned or failed counts as a use. Bookings in the
   * same cart (`bookingGroupId`) are one checkout, so they share the code.
   */
  async checkPromoCode(
    travelerId: string,
    rawCode: string | null | undefined,
    opts: { manager?: EntityManager; bookingGroupId?: string | null } = {},
  ): Promise<{ code: string } | { error: string } | null> {
    const code = normalizePromoCode(rawCode);
    if (!code) return null;
    if (!isNoTravelerFeeCode(code)) return { error: PROMO_INVALID_MESSAGE };

    const repo = (opts.manager ?? this.dataSource.manager).getRepository(
      Booking,
    );
    const qb = repo
      .createQueryBuilder('b')
      .where('b.travelerId = :tid', { tid: travelerId })
      .andWhere('UPPER(b.discountCode) = :code', { code })
      .andWhere('b.paymentStatus NOT IN (:...dead)', {
        dead: [PaymentStatus.pending, PaymentStatus.failed],
      });
    if (opts.bookingGroupId) {
      qb.andWhere('(b.bookingGroupId IS NULL OR b.bookingGroupId <> :gid)', {
        gid: opts.bookingGroupId,
      });
    }
    if (await qb.getExists()) return { error: PROMO_USED_MESSAGE };
    return { code };
  }

  private async resolvePromoCode(
    manager: EntityManager,
    travelerId: string,
    rawCode: string | null | undefined,
    bookingGroupId: string | null,
  ): Promise<string | null> {
    const result = await this.checkPromoCode(travelerId, rawCode, {
      manager,
      bookingGroupId,
    });
    if (!result) return null;
    if ('error' in result) throw new BadRequestException(result.error);
    return result.code;
  }

  /**
   * Checks the client's service fee against the platform's configured rate.
   *
   * The amount charged is whatever `total_cost` the app sends — the admin
   * Settings page has therefore only ever been advisory, and a stale or
   * modified client can charge any fee it likes, including none. The settlement
   * engine now divides money using `serviceFeesCents`, so this number has to
   * become trustworthy.
   *
   * WARNING PHASE: this only logs. Both apps compute the fee themselves today,
   * and rejecting outright would take checkout down for every client that has
   * not shipped the matching change. Once the logs are quiet, turn the
   * `logger.warn` below into a `BadRequestException` — the arithmetic and the
   * tolerance are already settled here, so that is a one-line change.
   */
  private async auditServiceFee(
    breakdown: PriceBreakdownDto,
    travelerFeeWaived = false,
  ): Promise<void> {
    const subTotal = breakdown.sub_total;
    if (subTotal === undefined || subTotal <= 0) {
      this.logger.warn(
        'Booking price_breakdown omitted sub_total — service fee cannot be verified',
      );
      return;
    }

    const { travelerServiceFeePercent } =
      await this.platformSettingsService.getFees();
    const expectedFee = travelerFeeWaived
      ? 0
      : Math.round(subTotal * travelerServiceFeePercent) / 100;
    const expectedTotal = subTotal + expectedFee;

    // A cent of slack: the app rounds in its own order and currency values
    // cross the wire as floats.
    if (Math.abs(breakdown.total_cost - expectedTotal) > 0.01) {
      this.logger.warn(
        `Price mismatch: client charged ${breakdown.total_cost.toFixed(2)} ` +
          `(fee ${(breakdown.service_fee ?? 0).toFixed(2)}), platform expects ` +
          `${expectedTotal.toFixed(2)} (fee ${expectedFee.toFixed(2)} at ` +
          `${travelerServiceFeePercent}% of ${subTotal.toFixed(2)})`,
      );
    }
  }

  /**
   * What a traveler cancelling THIS booking right now would settle to.
   *
   * The single source of truth for the amounts, shared by the cancel itself and
   * the preview endpoint — a preview computed any other way would eventually
   * promise a number the cancel does not pay.
   */
  resolveSettlement(
    booking: Booking,
    sources: PolicySources | null,
  ): Settlement {
    const policy = resolveEffectivePolicy(
      booking.cancellationPolicySnapshot ?? null,
      sources,
    );
    return settleCancellation({
      totalCents: booking.totalCents,
      serviceFeesCents: this.settlementFeeFor(booking),
      policy,
      days: daysUntilCheckIn(booking.checkInDate!),
      hostCommitted: booking.hostCommitted,
    });
  }

  /**
   * The platform's cut of a booking, for settlement purposes.
   *
   * `serviceFeesCents` is client-supplied on every booking taken before fee
   * enforcement shipped, so it can be 0 on rows where a fee was genuinely
   * charged. `totalCents - baseAmountCents` recovers it from two values we
   * store ourselves and that are self-consistent by construction.
   *
   * When neither is usable the answer is 0 — the platform keeps nothing and
   * the host receives the remainder. That is the safe direction: it can never
   * credit RideJoy money it did not collect.
   */
  private settlementFeeFor(booking: Booking): number {
    if (booking.serviceFeesCents > 0) return booking.serviceFeesCents;
    // A promo code waived the fee: there is nothing to infer, and total − base
    // would wrongly count add-ons and cleaning as the platform's cut.
    if (booking.discountCode && isNoTravelerFeeCode(booking.discountCode)) {
      return 0;
    }

    const implied = booking.totalCents - booking.baseAmountCents;
    if (implied > 0 && implied < booking.totalCents) {
      this.logger.log(
        `Booking ${booking.id}: service fee missing, inferred ${implied} cents from total − base`,
      );
      return implied;
    }

    this.logger.warn(
      `Booking ${booking.id}: service fee indeterminate — platform retains nothing`,
    );
    return 0;
  }

  /**
   * Recompute and persist how a cancelled booking's money divided.
   *
   * THE only writer of `host_retained_cents` / `platform_retained_cents`. Every
   * cancel path calls it — the traveler cancel, host cancel and decline, both
   * crons, cart checkout, and the admin settlement service. Deriving the split
   * at each of those call sites instead is what let `hostDecline` sit for
   * months writing a `paymentStatus` of `refunded` while leaving
   * `refundAmountCents` at zero.
   *
   * Reads the row FRESH rather than trusting a copy the caller loaded before
   * its own update, and is safe to call more than once: the amounts are a pure
   * function of the row, so a second call on unchanged data is a no-op and a
   * call after an admin tops up a partial refund simply lands on the new answer.
   *
   * Nothing is retained unless every one of these holds:
   *   • the TRAVELER cancelled — anyone else cancelling is a full refund;
   *   • the booking is `cancelled`, not `disputed` — a refund that FAILED to
   *     send leaves `refundAmountCents` at 0, which would otherwise read as
   *     "we kept everything" and pay the host for money still owed out;
   *   • the payment was actually captured — a voided hold never collected a
   *     cent, so there is nothing to divide;
   *   • no adjudication is still open — a custom-policy cancel marks itself
   *     `cancelled` with 0 refunded the instant the traveler clicks, and the
   *     money stays unallocated until an admin decides.
   * The host additionally needs `hostCommitted`.
   */
  async applySettlement(
    manager: EntityManager,
    bookingId: string,
  ): Promise<void> {
    const bookingRepo = manager.getRepository(Booking);
    const booking = await bookingRepo.findOne({ where: { id: bookingId } });
    if (!booking) return;

    const settled =
      booking.cancelledBy === CancelledBy.traveler &&
      booking.status === BookingStatus.cancelled &&
      SETTLED_PAYMENT_STATUSES.includes(booking.paymentStatus);

    let eligible = settled;
    if (eligible) {
      const open = await manager
        .getRepository(BookingRefundAdjudication)
        .count({
          where: {
            bookingId: booking.id,
            status: In(OPEN_ADJUDICATION_STATUSES),
          },
        });
      if (open > 0) eligible = false;
    }

    const split = eligible
      ? deriveRetention({
          totalCents: booking.totalCents,
          serviceFeesCents: this.settlementFeeFor(booking),
          refundedCents: booking.refundAmountCents,
          hostEligible: booking.hostCommitted,
        })
      : { hostRetainedCents: 0, platformRetainedCents: 0 };

    if (
      booking.hostRetainedCents === split.hostRetainedCents &&
      booking.platformRetainedCents === split.platformRetainedCents
    ) {
      return;
    }

    await bookingRepo.update(booking.id, {
      hostRetainedCents: split.hostRetainedCents,
      platformRetainedCents: split.platformRetainedCents,
    });

    this.logger.log(
      `Booking ${booking.id} settled: refunded ${booking.refundAmountCents}, ` +
        `host ${split.hostRetainedCents}, platform ${split.platformRetainedCents}`,
    );
  }

  /**
   * The headline rate for one unit of stay — a night, or for a day experience
   * the single day the traveler booked.
   *
   * Day experiences never fill in `perNight`: their wizard writes an entirely
   * different set of keys (`groupPricing`, `flatRatePerPerson`, tiered
   * adult/child), so without the branch below every one of them quotes at
   * `basePrice`, which they also never set — i.e. $0.
   *
   * `party` is only consulted by the per-person structures; the nightly ladder
   * ignores it, so existing callers keep their old answer.
   */
  getBaseRate(
    property: Property,
    party: { guests?: number; adults?: number; children?: number } = {},
  ): number {
    const pricing = property.pricing as any;
    if (!pricing) return property.basePrice ?? 0;

    if (allowsDayUse(property)) {
      const guests = Math.max(1, party.guests ?? 1);
      const adults = Math.max(0, party.adults ?? guests);
      const children = Math.max(0, party.children ?? 0);

      // One price for the whole booking, regardless of party size.
      if (pricing.groupPricingEnabled && pricing.groupPricing > 0) {
        return pricing.groupPricing;
      }
      if (pricing.flatRatePerPersonEnabled && pricing.flatRatePerPerson > 0) {
        return pricing.flatRatePerPerson * guests;
      }
      if (
        pricing.tieredPricingEnabled &&
        (pricing.tieredPricingAdult > 0 || pricing.tieredPricingChild > 0)
      ) {
        return (
          (pricing.tieredPricingAdult ?? 0) * adults +
          (pricing.tieredPricingChild ?? 0) * children
        );
      }
      // No day-experience structure set — fall through to the nightly ladder
      // below, which a combined listing may still have filled in.
    }

    // Horse listings charge one rate, per horse OR per night. Per horse already
    // covers each night, and when both are saved it is the one that applies.
    if (
      property.listingCategory === 'horse_accommodation' &&
      pricing.perHorseEnabled &&
      pricing.perHorse > 0
    ) {
      return pricing.perHorse;
    }
    if (pricing.perNightEnabled && pricing.perNight > 0) {
      return pricing.perNight;
    }
    if (pricing.perDayEnabled && pricing.perDay > 0) {
      return pricing.perDay;
    }
    if (pricing.perPersonEnabled && pricing.perPerson > 0) {
      return pricing.perPerson;
    }
    if (pricing.packagePriceEnabled && pricing.packagePrice > 0) {
      return pricing.packagePrice;
    }

    return property.basePrice ?? 0;
  }

  /**
   * Recompute the calendar for a date range from actual unit usage.
   *
   * One helper for both directions. A date is auto-blocked when its last unit
   * is taken and auto-unblocked when one frees up, so a cancellation on a
   * 10-room property reopens the date without anyone having to track which
   * booking blocked it.
   *
   * Host blackout dates are never touched: only rows this engine blocked carry
   * `is_auto_blocked`, and only those are cleared. Booking-driven blocks also
   * never overwrite a host block — if the host already closed the date, it just
   * stays closed.
   */
  async syncCalendarForRange(
    propertyId: string,
    checkInDate: string,
    checkOutDate: string,
    manager: import('typeorm').EntityManager,
  ): Promise<void> {
    const property = await manager.getRepository(Property).findOne({
      where: { id: propertyId },
      select: ['id', 'unitsTotal'],
    });
    const unitsTotal = Math.max(1, property?.unitsTotal ?? 1);

    const remaining = await this.availabilityService.remainingUnitsByDate(
      propertyId,
      unitsTotal,
      checkInDate,
      checkOutDate,
      manager,
    );

    const soldOutDates: string[] = [];
    const openDates: string[] = [];
    for (const [dateStr, unitsLeft] of remaining) {
      (unitsLeft <= 0 ? soldOutDates : openDates).push(dateStr);
    }

    // Two statements for the whole range, however many nights it spans — this
    // runs inside the property row lock on the confirm/webhook path, so a
    // per-night read+write would hold that lock for 2N round trips.
    //
    // Host blocks outrank the engine in both directions, enforced in SQL so it
    // holds even if a row changed after we computed usage: the upsert's WHERE
    // skips a row the host blocked by hand, and the clear below only touches
    // rows carrying `is_auto_blocked`.
    if (soldOutDates.length > 0) {
      await manager.query(
        `INSERT INTO "property_calendars"
           ("property_id", "date", "is_available", "is_blocked", "is_auto_blocked", "notes")
         SELECT $1::uuid, d::date, false, true, true, 'Sold out'
         FROM unnest($2::text[]) AS d
         ON CONFLICT ("property_id", "date") DO UPDATE
           SET "is_available" = false,
               "is_blocked" = true,
               "is_auto_blocked" = true,
               "updated_at" = now()
           WHERE NOT ("property_calendars"."is_blocked"
                      AND NOT "property_calendars"."is_auto_blocked")`,
        [propertyId, soldOutDates],
      );
    }

    if (openDates.length > 0) {
      await manager.query(
        `UPDATE "property_calendars"
         SET "is_blocked" = false,
             "is_available" = true,
             "is_auto_blocked" = false,
             "notes" = NULL,
             "updated_at" = now()
         WHERE "property_id" = $1::uuid
           AND "date" = ANY($2::date[])
           AND "is_auto_blocked" = true`,
        [propertyId, openDates],
      );
    }
  }

  /** Refresh the calendar after a booking frees its units (cancel / refund / expiry). */
  private async unblockDatesForBooking(
    booking: Booking,
    manager: import('typeorm').EntityManager,
  ): Promise<void> {
    if (!booking.propertyId || !booking.checkInDate || !booking.checkOutDate)
      return;

    await this.syncCalendarForRange(
      booking.propertyId,
      booking.checkInDate,
      booking.checkOutDate,
      manager,
    );
  }

  /** Refresh the calendar after a booking takes its units. */
  private async blockDatesForBooking(booking: Booking): Promise<void> {
    if (!booking.propertyId || !booking.checkInDate || !booking.checkOutDate)
      return;

    await this.dataSource.transaction(async (mgr) => {
      await this.syncCalendarForRange(
        booking.propertyId!,
        booking.checkInDate!,
        booking.checkOutDate!,
        mgr,
      );
    });
  }

  toResponseDto(
    booking: Booking,
    extra?: { nights: number; pricePerNight: number },
    property?: PropertySnapshotDto,
    host?: HostSnapshotDto,
    traveler?: TravelerSnapshotDto,
    reviewed?: boolean,
    horses?: HorseSnapshotDto[],
  ): BookingResponseDto {
    const dto = new BookingResponseDto();
    dto.id = booking.id;
    dto.propertyId = booking.propertyId;
    dto.hostId = booking.hostId;
    // Mirrored from the host snapshot so callers that already resolve the host
    // pay nothing extra. Stays null on the call sites that pass no host.
    dto.businessId = host?.businessId ?? null;
    dto.listingId = booking.listingId;
    dto.travelerId = booking.travelerId;
    dto.bookingGroupId = booking.bookingGroupId ?? null;
    dto.status = booking.status;
    dto.bookingType = booking.bookingType;
    dto.capacityOverage = booking.capacityOverage ?? null;
    dto.paymentStatus = booking.paymentStatus;
    dto.hostApprovalStatus = booking.hostApprovalStatus;
    dto.checkInDate = booking.checkInDate;
    // A day-use booking is stored as `checkIn → checkIn + 1` so the half-open
    // availability queries can see it. The traveler picked one date, so that is
    // the date they get back.
    dto.isDayUse = booking.isDayUse ?? false;
    dto.checkOutDate = dto.isDayUse
      ? booking.checkInDate
      : booking.checkOutDate;
    dto.slotStartTime = booking.slotStartTime ?? null;
    dto.slotEndTime = booking.slotEndTime ?? null;
    dto.guestCount = booking.guestCount;
    dto.unitsCount = booking.unitsCount ?? 1;
    dto.totalCents = booking.totalCents;
    dto.paymentPlan = booking.paymentPlan
      ? {
          tripTotalCents: booking.paymentPlan.tripTotalCents,
          firstChargeCents: booking.paymentPlan.firstChargeCents,
          hostDepositCents: booking.paymentPlan.hostDepositCents,
          balanceDueDate: booking.paymentPlan.balanceDueDate,
        }
      : null;
    dto.baseAmountCents = booking.baseAmountCents;
    dto.serviceFeesCents = booking.serviceFeesCents;
    dto.currency = booking.currency;
    dto.notes = booking.notes;
    // Map checkout fields to DTO response
    dto.adultCount = booking.adultCount;
    dto.children02Count = booking.children02Count;
    dto.children38Count = booking.children38Count;
    dto.adolescentsCount = booking.adolescentsCount;
    dto.horseCount = booking.horseCount;
    dto.horses = horses ?? [];
    /*
     * Falls back to the legacy column when the caller resolved no horses, so
     * this never reads as "no horses" for a booking that has one. It can still
     * under-report a multi-horse booking there, which is why every read path
     * that returns horse data resolves the list.
     */
    dto.savedHorseIds =
      dto.horses.length > 0
        ? dto.horses.map((h) => h.id)
        : booking.savedHorseId
          ? [booking.savedHorseId]
          : [];
    // Deprecated single-horse fields, kept exactly as they were.
    dto.savedHorseId = booking.savedHorseId;
    dto.horse = dto.horses[0] ?? null;
    dto.guestHorseCount = booking.guestHorseCount;
    dto.guestHorseBirthday = booking.guestHorseBirthday;
    dto.guestHorseGender = booking.guestHorseGender;
    dto.guestHorseBreed = booking.guestHorseBreed;
    dto.dogCount = booking.dogCount;
    dto.catCount = booking.catCount;
    dto.discountCode = booking.discountCode;
    dto.feedTurnoutService = booking.feedTurnoutService;
    dto.additionalHay = booking.additionalHay;
    dto.additionalBedding = booking.additionalBedding;
    dto.muckingServices = booking.muckingServices;
    dto.confirmRigFit = booking.confirmRigFit;
    dto.confirmHealthCertifications = booking.confirmHealthCertifications;
    dto.purchaseTripInsurance = booking.purchaseTripInsurance;
    dto.priceBreakdown = booking.priceBreakdown;
    dto.stripeClientSecret = booking.stripeClientSecret;
    dto.stripePaymentIntentId = booking.stripePaymentIntentId;
    dto.holdExpiresAt = booking.holdExpiresAt?.toISOString() ?? null;
    dto.hostResponseDeadline =
      booking.hostResponseDeadline?.toISOString() ?? null;
    dto.releaseOfLiabilityAcceptedAt =
      booking.releaseOfLiabilityAcceptedAt?.toISOString() ?? null;
    dto.refundAmountCents = booking.refundAmountCents ?? 0;
    /*
     * The booking row alone can only say "money moved" or "it didn't" — it
     * carries no flag for "an admin still has to decide". So this is the
     * closed-case answer, and `applyRefundStatuses` upgrades the bookings that
     * have an open adjudication to `pending_review` on the read paths. Callers
     * that already know the answer (cancelBooking) overwrite it directly.
     */
    dto.refundStatus =
      dto.refundAmountCents > 0 ? RefundStatus.settled : RefundStatus.none;
    dto.confirmedAt = booking.confirmedAt?.toISOString() ?? null;
    dto.cancelledAt = booking.cancelledAt?.toISOString() ?? null;
    dto.cancelReason = booking.cancelReason;
    dto.cancelledBy = booking.cancelledBy ?? null;
    dto.hostRetainedCents = booking.hostRetainedCents ?? 0;
    dto.platformRetainedCents = booking.platformRetainedCents ?? 0;
    dto.refundBreakdown =
      booking.status === BookingStatus.cancelled
        ? {
            paidCents: booking.totalCents,
            refundedCents: booking.refundAmountCents,
            // The host's line is everything withheld that wasn't the platform's
            // fee — the deposit, plus whatever the policy window kept on top of
            // it on a late cancellation.
            depositWithheldCents: booking.hostRetainedCents ?? 0,
            serviceFeeWithheldCents: booking.platformRetainedCents ?? 0,
          }
        : null;
    dto.createdAt = booking.createdAt.toISOString();
    dto.updatedAt = booking.updatedAt.toISOString();

    if (extra) {
      dto.pricing = {
        // A day experience occupies no night, however many days it spans.
        // `extra.nights` is already the real day-count in every case (1 for a
        // single day, N for a multi-day experience or an ordinary N-night
        // stay) — `days` is what a day-experience receipt shows instead.
        nights: dto.isDayUse ? 0 : extra.nights,
        days: extra.nights,
        pricePerNight: extra.pricePerNight,
        baseAmountCents: booking.baseAmountCents,
        serviceFeesCents: booking.serviceFeesCents,
        totalCents: booking.totalCents,
        currency: booking.currency,
      };
    }
    dto.property = property ?? null;
    dto.host = host ?? null;
    dto.traveler = traveler ?? null;
    dto.hasReviewed = reviewed ?? false;
    return dto;
  }

  /**
   * Marks the responses whose refund an admin has not settled yet.
   *
   * One indexed query over `booking_refund_adjudications` for the whole page —
   * `booking_id` is unique there, so this is a cheap id lookup, and it stays a
   * no-op cost-wise on the overwhelming majority of pages where nothing is
   * under review.
   *
   * `failed` counts as pending on purpose: Stripe rejected the refund, the
   * booking is parked as `disputed`, and an admin re-decides to retry. Nothing
   * is settled from the traveler's point of view, so saying "no refund" there
   * would be the same lie this field exists to prevent.
   *
   * Mutates in place and returns the same array, so it can wrap a `.map()`.
   */
  private async applyRefundStatuses(
    dtos: BookingResponseDto[],
  ): Promise<BookingResponseDto[]> {
    // Only a cancelled or disputed booking can have one; skip the query
    // entirely on a page of live trips, which is most of them.
    const candidateIds = dtos
      .filter(
        (d) =>
          d.status === BookingStatus.cancelled ||
          d.status === BookingStatus.disputed,
      )
      .map((d) => d.id);
    if (candidateIds.length === 0) return dtos;

    const open = await this.adjudicationRepo.find({
      where: {
        bookingId: In(candidateIds),
        status: In([
          RefundAdjudicationStatus.pending,
          RefundAdjudicationStatus.settling,
          RefundAdjudicationStatus.failed,
        ]),
      },
      select: ['bookingId'],
    });
    const pending = new Set(open.map((a) => a.bookingId));
    for (const dto of dtos) {
      if (pending.has(dto.id)) dto.refundStatus = RefundStatus.pending_review;
    }
    return dtos;
  }

  /**
   * Set of booking ids (from the given list) the traveler has already reviewed.
   * Reviews store the booking they were written for, so this is an exact
   * per-booking check.
   */
  private async reviewedBookingIds(
    travelerId: string,
    bookingIds: string[],
  ): Promise<Set<string>> {
    if (bookingIds.length === 0) return new Set();
    const rows = await this.reviewRepo.find({
      where: { authorId: travelerId, bookingId: In(bookingIds) },
      select: ['bookingId'],
    });
    return new Set(
      rows.map((r) => r.bookingId).filter((id): id is string => !!id),
    );
  }
}
