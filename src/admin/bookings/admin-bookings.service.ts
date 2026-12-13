import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Booking, BookingStatus } from '../../bookings/entities/booking.entity';
import { BookingsService } from '../../bookings/bookings.service';
import { RefundSettlementService } from '../../bookings/refund-settlement.service';
import { AuditLogService } from '../audit/audit-log.service';
import {
  cursorSelect,
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';
import { bookingAttentionSql } from './booking-attention';
import { BookingListQueryDto } from './dto/booking-list-query.dto';
import {
  AdminHostProfileStatusService,
  type HostProfileStatus,
} from '../hosts/admin-host-profile-status.service';

/**
 * The party and request fields. The list carries the headline counts so the
 * Requests tab can say "2 guests · 3 horses" per row; the detail view adds the
 * rest of what the traveler filled in.
 */
const REQUEST_SUMMARY_SELECT = [
  'b.booking_type AS booking_type',
  'b.host_approval_status AS host_approval_status',
  'b.host_response_deadline AS host_response_deadline',
  'b.guest_count AS guest_count',
  'b.adult_count AS adult_count',
  'b.children_0_2_count AS children_0_2_count',
  'b.children_3_8_count AS children_3_8_count',
  'b.adolescents_count AS adolescents_count',
  'b.horse_count AS horse_count',
  'b.guest_horse_count AS guest_horse_count',
  'b.dog_count AS dog_count',
  'b.cat_count AS cat_count',
  'b.units_count AS units_count',
  'b.is_day_use AS is_day_use',
  'b.capacity_overage AS capacity_overage',
];

const REQUEST_DETAIL_SELECT = [
  ...REQUEST_SUMMARY_SELECT,
  'b.slot_start_time AS slot_start_time',
  'b.slot_end_time AS slot_end_time',
  'b.guest_horse_birthday AS guest_horse_birthday',
  'b.guest_horse_gender AS guest_horse_gender',
  'b.guest_horse_breed AS guest_horse_breed',
  'b.notes AS notes',
  'b.discount_code AS discount_code',
  'b.feed_turnout_service AS feed_turnout_service',
  'b.additional_hay AS additional_hay',
  'b.additional_bedding AS additional_bedding',
  'b.mucking_services AS mucking_services',
  'b.confirm_rig_fit AS confirm_rig_fit',
  'b.confirm_health_certifications AS confirm_health_certifications',
  'b.purchase_trip_insurance AS purchase_trip_insurance',
  'b.release_of_liability_accepted_at AS release_of_liability_accepted_at',
  'b.base_amount_cents AS base_amount_cents',
  'b.service_fees_cents AS service_fees_cents',
  'b.price_breakdown AS price_breakdown',
  'b.currency AS currency',
  'b.host_approved_at AS host_approved_at',
  'b.host_declined_at AS host_declined_at',
  'b.cancelled_by AS cancelled_by',
  'traveler.phone AS traveler_phone',
  'host.phone AS host_phone',
];

interface BookingRow {
  id: string;
  listing_id: string | null;
  traveler_id: string;
  status: string;
  total_cents: number;
  check_in_date: string | null;
  check_out_date: string | null;
  stripe_payment_intent_id: string | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  created_at: Date;
  /** `created_at` as Postgres renders it, microseconds intact — what the page
   *  cursor is built from. The driver's Date cannot carry it: it loses the
   *  microseconds and reads a zone-less UTC timestamp as local time. */
  created_at_cursor?: string;
  updated_at: Date;
  traveler_email: string | null;
  traveler_first_name: string | null;
  traveler_last_name: string | null;
  traveler_photo_url: string | null;
  listing_title: string | null;
  host_id: string | null;
  host_email: string | null;
  host_first_name: string | null;
  host_last_name: string | null;
  payment_status: string;
  payment_method: string | null;
  refund_amount_cents: number;
}

/**
 * The payment fields, as the detail and disputed views shape them. The list
 * carries them too now — an operator scanning 109 bookings could not see
 * which ones were paid without opening each — but a *refund decision* still
 * belongs on a view that shows the method: an Affirm refund is async and,
 * once submitted, cannot be called back.
 */
interface BookingPayment {
  payment_status: string;
  payment_method: string | null;
  refund_amount_cents: number;
}

interface DisputedBookingRow extends BookingRow, BookingPayment {}

interface BookingDetail extends BookingRow, BookingPayment {
  host_email: string | null;
  host_first_name: string | null;
  host_last_name: string | null;
  host_photo_url: string | null;
  [requestField: string]: unknown;
}

@Injectable()
export class AdminBookingsService {
  private readonly logger = new Logger(AdminBookingsService.name);

  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    private readonly bookingsService: BookingsService,
    // Shared with the refund queue so the two admin refund doors cannot
    // disagree about what has already been paid out.
    private readonly settlement: RefundSettlementService,
    private readonly audit: AuditLogService,
    private readonly hostProfiles: AdminHostProfileStatusService,
  ) {}

  async list(q: BookingListQueryDto): Promise<{
    data: (BookingRow & { host_profile_complete?: boolean | null })[];
    next_cursor: string | null;
    total: number;
  }> {
    const limit = q.limit ?? 50;

    const qb = this.bookings
      .createQueryBuilder('b')
      .select([
        'b.id AS id',
        // The joined id, not b.listing_id: 57 of 109 bookings carry a
        // listing_id matching no listing row, and the console links this
        // column to the listing page. Null means there is no page to open.
        'l.id AS listing_id',
        'b.traveler_id AS traveler_id',
        'b.status AS status',
        'b.total_cents AS total_cents',
        'b.check_in_date AS check_in_date',
        'b.check_out_date AS check_out_date',
        'b.stripe_payment_intent_id AS stripe_payment_intent_id',
        'b.cancelled_at AS cancelled_at',
        'b.cancel_reason AS cancel_reason',
        'b.created_at AS created_at',
        cursorSelect('b.created_at', 'created_at_cursor'),
        'b.updated_at AS updated_at',
        'b.host_id AS host_id',
        'u.email AS traveler_email',
        'u.first_name AS traveler_first_name',
        'u.last_name AS traveler_last_name',
        'u.profile_photo_url AS traveler_photo_url',
        // 52% of bookings carry a listing_id matching no listing row, which
        // left the Listing column empty for half the table. The property is
        // what the mobile flow actually books, so fall back to its title.
        'COALESCE(l.title, p.title) AS listing_title',
        // The other side of the booking. The list returned `host_id` and
        // nothing else, so the console could only print the word "Host".
        'hu.email AS host_email',
        'hu.first_name AS host_first_name',
        'hu.last_name AS host_last_name',
        // Where the money stands. Scanning a list for unpaid bookings meant
        // opening them one at a time.
        'b.payment_status AS payment_status',
        'b.payment_method AS payment_method',
        'b.refund_amount_cents AS refund_amount_cents',
        ...REQUEST_SUMMARY_SELECT,
      ])
      .leftJoin('users', 'u', 'u.id = b.traveler_id')
      .leftJoin('users', 'hu', 'hu.id = b.host_id')
      .leftJoin('listings', 'l', 'l.id = b.listing_id')
      .leftJoin('properties', 'p', 'p.id = b.property_id')
      .orderBy('b.created_at', 'DESC')
      // Tiebreaker must match the sort direction: the keyset predicate below is
      // a row-wise `<`, which only tracks `(created_at DESC, id DESC)`. With
      // `id ASC`, rows sharing a `created_at` are skipped across page bounds.
      .addOrderBy('b.id', 'DESC')
      .limit(limit + 1);

    if (q.status && q.status.length > 0) {
      qb.andWhere('b.status IN (:...statuses)', { statuses: q.status });
    }

    if (q.userId) {
      // Reads b.host_id directly rather than going through listings, which is
      // null for half the table.
      const predicate =
        q.side === 'host'
          ? 'b.host_id = :userId'
          : q.side === 'traveler'
            ? 'b.traveler_id = :userId'
            : '(b.traveler_id = :userId OR b.host_id = :userId)';
      qb.andWhere(predicate, { userId: q.userId });
    }

    if (q.attention) {
      qb.andWhere(bookingAttentionSql(q.attention, 'b'));
    }

    if (q.propertyId) {
      qb.andWhere('b.property_id = :propertyId', { propertyId: q.propertyId });
    }

    if (q.bookingType) {
      qb.andWhere('b.booking_type = :bookingType', {
        bookingType: q.bookingType,
      });
    }

    if (q.q) {
      // Search the property title too, or "search by listing" silently misses
      // every booking whose listing row is gone.
      qb.andWhere(
        '(u.email ILIKE :q OR l.title ILIKE :q OR p.title ILIKE :q)',
        {
          q: `%${q.q}%`,
        },
      );
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    // A cursor that is not ours drops the client to page one rather than
    // reaching the timestamp cast.
    const cursor = decodeCursor(q.cursor);
    if (cursor) {
      qb.andWhere(
        '(b.created_at, b.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        {
          ts: cursor.ts,
          id: cursor.id,
        },
      );
    }

    const rows: BookingRow[] = await qb.getRawMany();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    // From the text Postgres rendered, not from the driver's Date: the Date is
    // this UTC timestamp read as local time, so `toISOString()` moved the
    // cursor by the server's offset and the next page skipped every row in
    // between. See common/pagination/keyset-cursor.ts.
    const next_cursor = hasMore
      ? encodeCursor(last.created_at_cursor ?? last.created_at, last.id)
      : null;

    // The cursor column is plumbing, not part of the row's shape.
    for (const row of data) delete row.created_at_cursor;

    // The Requests tab flags requests whose host cannot take them yet. Only
    // computed there: it is a status read per host, which the full ledger has
    // no use for.
    if (q.bookingType === 'request') {
      const complete = await this.hostProfiles.completeness(
        data.map((r) => r.host_id).filter((id): id is string => !!id),
      );
      return {
        data: data.map((r) => ({
          ...r,
          host_profile_complete: r.host_id
            ? (complete.get(r.host_id) ?? null)
            : null,
        })),
        next_cursor,
        total,
      };
    }

    return { data, next_cursor, total };
  }

  /**
   * Bookings parked in "disputed" — these are refund failures (sync at cancel
   * time, or async via the charge.refund.updated webhook) that need an operator
   * to retry the refund manually. Selects the payment/refund fields the generic
   * list omits so the row is actionable on its own.
   */
  async disputed(): Promise<DisputedBookingRow[]> {
    return this.bookings
      .createQueryBuilder('b')
      .select([
        'b.id AS id',
        'b.listing_id AS listing_id',
        'b.traveler_id AS traveler_id',
        'b.status AS status',
        'b.total_cents AS total_cents',
        'b.refund_amount_cents AS refund_amount_cents',
        'b.payment_status AS payment_status',
        'b.payment_method AS payment_method',
        'b.stripe_payment_intent_id AS stripe_payment_intent_id',
        'b.check_in_date AS check_in_date',
        'b.check_out_date AS check_out_date',
        'b.cancelled_at AS cancelled_at',
        'b.cancel_reason AS cancel_reason',
        'b.created_at AS created_at',
        cursorSelect('b.created_at', 'created_at_cursor'),
        'b.updated_at AS updated_at',
        'b.host_id AS host_id',
        'u.email AS traveler_email',
        // The queue names the person whose money is stuck, and an email alone
        // doesn't name anyone whose account has since been deleted.
        'u.first_name AS traveler_first_name',
        'u.last_name AS traveler_last_name',
        'u.profile_photo_url AS traveler_photo_url',
        'COALESCE(l.title, p.title) AS listing_title',
        // The other side of the booking. The list returned `host_id` and
        // nothing else, so the console could only print the word "Host".
        'hu.email AS host_email',
        'hu.first_name AS host_first_name',
        'hu.last_name AS host_last_name',
        // Where the money stands. Scanning a list for unpaid bookings meant
        // opening them one at a time.
        'b.payment_status AS payment_status',
        'b.payment_method AS payment_method',
        'b.refund_amount_cents AS refund_amount_cents',
      ])
      .leftJoin('users', 'u', 'u.id = b.traveler_id')
      .leftJoin('users', 'hu', 'hu.id = b.host_id')
      .leftJoin('listings', 'l', 'l.id = b.listing_id')
      .leftJoin('properties', 'p', 'p.id = b.property_id')
      .where('b.status = :status', { status: 'disputed' as BookingStatus })
      .orderBy('b.updated_at', 'DESC')
      .getRawMany();
  }

  async detail(id: string): Promise<BookingDetail> {
    const row: BookingDetail | undefined = await this.bookings
      .createQueryBuilder('b')
      .select([
        'b.id AS id',
        'b.listing_id AS listing_id',
        'b.traveler_id AS traveler_id',
        'b.status AS status',
        'b.total_cents AS total_cents',
        'b.check_in_date AS check_in_date',
        'b.check_out_date AS check_out_date',
        'b.stripe_payment_intent_id AS stripe_payment_intent_id',
        'b.payment_status AS payment_status',
        'b.payment_method AS payment_method',
        'b.refund_amount_cents AS refund_amount_cents',
        'b.cancelled_at AS cancelled_at',
        'b.cancel_reason AS cancel_reason',
        'b.created_at AS created_at',
        cursorSelect('b.created_at', 'created_at_cursor'),
        'b.updated_at AS updated_at',
        'traveler.email AS traveler_email',
        'traveler.first_name AS traveler_first_name',
        'traveler.last_name AS traveler_last_name',
        'traveler.profile_photo_url AS traveler_photo_url',
        'COALESCE(l.title, p.title) AS listing_title',
        'b.host_id AS host_id',
        'host.email AS host_email',
        // The Guest card shows a person; the Host card showed a bare email.
        'host.first_name AS host_first_name',
        'host.last_name AS host_last_name',
        'host.profile_photo_url AS host_photo_url',
        ...REQUEST_DETAIL_SELECT,
      ])
      .leftJoin('users', 'traveler', 'traveler.id = b.traveler_id')
      .leftJoin('listings', 'l', 'l.id = b.listing_id')
      .leftJoin('properties', 'p', 'p.id = b.property_id')
      // Off `b.host_id`, not `l.host_id`: the column is on the booking and is
      // indexed, and going through listings lost the host on every booking
      // whose listing row is missing.
      .leftJoin('users', 'host', 'host.id = b.host_id')
      .where('b.id = :id', { id })
      .getRawOne();

    if (!row) throw new NotFoundException(`Booking ${id} not found`);

    // The horses the traveler is bringing, resolved the same way the host's
    // inbox resolves them. Both reads are best-effort: the booking itself
    // must render even if a horse lookup or the host status check fails.
    const [horses, hostProfile] = await Promise.all([
      this.loadHorses(id),
      row.host_id
        ? this.hostProfiles
            .status(row.host_id)
            .catch((): HostProfileStatus | null => null)
        : Promise.resolve(null),
    ]);

    return { ...row, horses, host_profile: hostProfile };
  }

  private async loadHorses(bookingId: string): Promise<unknown[]> {
    try {
      const entity = await this.bookings.findOne({ where: { id: bookingId } });
      if (!entity) return [];
      const map = await this.bookingsService.buildBookingHorsesMap([entity]);
      return map.get(bookingId) ?? [];
    } catch (err) {
      this.logger.warn(
        `Could not load horses for booking ${bookingId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [];
    }
  }

  /** Everything the console needs to judge a refund on this booking. */
  async refundContext(id: string) {
    return this.settlement.buildRefundContext(id);
  }

  /**
   * Refunds a booking from the admin console, outside the refund queue.
   *
   * The mechanics live in RefundSettlementService, shared with
   * `POST /admin/refund-adjudications/:id/decide`. Before they were shared,
   * refunding here bumped the booking total but left any open adjudication at
   * `pending` — so the refund queue kept offering an admin a booking that had
   * already been paid out, and nothing stopped them paying it twice. Settling
   * through one path is what makes that impossible rather than merely
   * unlikely.
   *
   * A booking with an open queue item is settled here and leaves the queue. A
   * booking someone is settling from the queue right now is refused with 409.
   * A booking whose decision is already settled may still be topped up; the
   * booking row, not the adjudication, is the source of truth for the clamp.
   */
  async refund(
    id: string,
    amountCents: number,
    reason: string,
    adminUserId: string,
    ip: string | null,
    expectedAlreadyRefundedCents?: number,
  ): Promise<void> {
    let result;
    try {
      result = await this.settlement.settleRefund({
        bookingId: id,
        amountCents,
        reason,
        adminUserId,
        source: 'ad_hoc',
        // An ad-hoc refund on a still-open stay ends it; a completed stay is
        // only refunded, never retroactively cancelled.
        cancelIfOpen: true,
        expectedAlreadyRefundedCents,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Record the attempt, but write no refund fields — the booking must not
      // read as refunded when nothing moved.
      await this.audit.write({
        adminUserId,
        action: 'admin.booking.refund',
        targetType: 'booking',
        targetId: id,
        payload: {
          amount_cents: amountCents,
          succeeded: false,
          error: message,
        },
        reason,
        ipAddress: ip ?? undefined,
      });
      this.logger.error(`Admin refund failed for booking ${id}: ${message}`);
      throw err;
    }

    await this.audit.write({
      adminUserId,
      action: 'admin.booking.refund',
      targetType: 'booking',
      targetId: id,
      payload: {
        amount_cents: result.refundedCents,
        total_refunded_cents: result.totalRefundedCents,
        succeeded: true,
        booking_cancelled: result.bookingCancelled,
        // Present when this also closed an item on the refund queue.
        adjudication_id: result.adjudicationId,
        adjudication_outcome: result.adjudicationOutcome,
      },
      reason,
      ipAddress: ip ?? undefined,
    });
  }
}
