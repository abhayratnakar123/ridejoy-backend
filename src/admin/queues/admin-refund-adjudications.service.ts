import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BookingRefundAdjudication,
  RefundAdjudicationStatus,
} from '../../bookings/entities/booking-refund-adjudication.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { RefundSettlementService } from '../../bookings/refund-settlement.service';
import { Listing } from '../../listings/entities/listing.entity';
import { User } from '../../users/entities/user.entity';
import { AuditLogService } from '../audit/audit-log.service';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface RefundAdjudicationRow {
  adjudicationId: string;
  bookingId: string;
  listingTitle: string | null;
  travelerEmail: string | null;
  totalCents: number;
  suggestedRefundCents: number;
  decidedRefundCents: number | null;
  daysUntilCheckIn: number;
  cancelledBy: string;
  cancelReason: string | null;
  status: RefundAdjudicationStatus;
  createdAt: Date;
}

/**
 * Admin settlement of refunds for bookings cancelled under a custom
 * cancellation policy.
 *
 * These bookings are already `cancelled` — the dates are released and the
 * traveler sees a cancelled trip — but no money has moved. The tier ladder
 * produced a suggestion; an admin decides the actual amount here, and only
 * then is Stripe called.
 */
@Injectable()
export class AdminRefundAdjudicationsService {
  private readonly logger = new Logger(AdminRefundAdjudicationsService.name);

  constructor(
    @InjectRepository(BookingRefundAdjudication)
    private readonly adjudications: Repository<BookingRefundAdjudication>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    // The one path that moves refund money. Shared with the ad-hoc refund on
    // a booking so the two cannot disagree about what has been paid out.
    private readonly settlement: RefundSettlementService,
    private readonly audit: AuditLogService,
  ) {}

  /**
   * Refunds awaiting a decision, oldest first — a traveler's money is being
   * held, so FIFO is the only defensible order.
   *
   * Keyset-paginated on `(created_at, id)`; the cursor is the base64 of
   * `"<iso timestamp>|<id>"`. Pass `status=failed` to work the retry queue.
   */
  async queue(
    statuses: RefundAdjudicationStatus[] = ['pending'],
    cursor?: string,
    limit = 50,
    search?: string,
  ): Promise<{
    data: RefundAdjudicationRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const qb = this.adjudications
      .createQueryBuilder('a')
      .leftJoin(Booking, 'b', 'b.id = a.booking_id')
      .leftJoin(Listing, 'l', 'l.id = b.listing_id')
      .leftJoin(User, 'u', 'u.id = b.traveler_id')
      .select([
        'a.id AS "adjudicationId"',
        'a.booking_id AS "bookingId"',
        'l.title AS "listingTitle"',
        'u.email AS "travelerEmail"',
        'a.total_cents AS "totalCents"',
        'a.suggested_refund_cents AS "suggestedRefundCents"',
        'a.decided_refund_cents AS "decidedRefundCents"',
        'a.days_until_check_in AS "daysUntilCheckIn"',
        'a.cancelled_by AS "cancelledBy"',
        'a.cancel_reason AS "cancelReason"',
        'a.status AS "status"',
        'a.created_at AS "createdAt"',
      ])
      .where('a.status IN (:...statuses)', { statuses })
      .orderBy('a.created_at', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .take(limit + 1);

    if (search) {
      qb.andWhere('(l.title ILIKE :search OR u.email ILIKE :search)', {
        search: `%${search}%`,
      });
    }

    // Counted before the cursor clause so it holds steady while paging.
    const total = await qb.clone().getCount();

    if (cursor) {
      const decoded = decodeCursor(cursor);
      const ts = decoded?.ts;
      const id = decoded?.id;
      qb.andWhere(
        '(a.created_at, a.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts, id },
      );
    }

    const rows = await qb.getRawMany<RefundAdjudicationRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    const next_cursor =
      hasMore && last
        ? encodeCursor(last.createdAt, last.adjudicationId)
        : null;
    return { data, next_cursor, total };
  }

  /** Everything the admin needs on one screen to decide an amount. */
  async detail(adjudicationId: string) {
    const adj = await this.adjudications.findOne({
      where: { id: adjudicationId },
      relations: ['booking'],
    });
    if (!adj) {
      throw new NotFoundException(`Adjudication ${adjudicationId} not found`);
    }

    return {
      id: adj.id,
      bookingId: adj.bookingId,
      status: adj.status,
      // The terms as they stood when the traveler paid, not as they stand now.
      policy: adj.policySnapshot,
      policyId: adj.policyId,
      totalCents: adj.totalCents,
      suggestedRefundCents: adj.suggestedRefundCents,
      daysUntilCheckIn: adj.daysUntilCheckIn,
      cancelledBy: adj.cancelledBy,
      cancelReason: adj.cancelReason,
      decidedRefundCents: adj.decidedRefundCents,
      decisionNotes: adj.decisionNotes,
      decidedAt: adj.decidedAt?.toISOString() ?? null,
      failureReason: adj.failureReason,
      booking: adj.booking
        ? {
            checkInDate: adj.booking.checkInDate,
            checkOutDate: adj.booking.checkOutDate,
            travelerId: adj.booking.travelerId,
            hostId: adj.booking.hostId,
            propertyId: adj.booking.propertyId,
            paymentStatus: adj.booking.paymentStatus,
            refundAmountCents: adj.booking.refundAmountCents,
          }
        : null,
      createdAt: adj.createdAt.toISOString(),
    };
  }

  /**
   * Settles one adjudication: this is where the money actually moves.
   *
   * The mechanics live in RefundSettlementService, which the ad-hoc refund on
   * a booking also goes through. That is the point: when these were two
   * separate implementations, an ad-hoc refund left the adjudication sitting
   * at `pending`, so this queue went on offering an admin a booking that had
   * already been paid out.
   *
   * This method keeps what is genuinely its own: the audit row and the
   * queue-specific error wording.
   */
  async decide(
    adjudicationId: string,
    refundAmountCents: number,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<{ ok: true; refundedCents: number }> {
    const adj = await this.adjudications.findOne({
      where: { id: adjudicationId },
      select: ['id', 'bookingId'],
    });
    if (!adj) {
      throw new NotFoundException(`Adjudication ${adjudicationId} not found`);
    }

    let result;
    try {
      result = await this.settlement.settleRefund({
        bookingId: adj.bookingId,
        amountCents: refundAmountCents,
        reason,
        adminUserId,
        source: 'adjudication',
        adjudicationId,
        // The booking is already cancelled by the time it reaches this queue.
        cancelIfOpen: false,
      });
    } catch (err) {
      // The settlement service has already parked the booking and marked the
      // row `failed`; record the attempt so the audit trail shows it.
      await this.audit.write({
        adminUserId,
        action: 'admin.refund_adjudication.decide',
        targetType: 'refund_adjudication',
        targetId: adjudicationId,
        payload: {
          booking_id: adj.bookingId,
          decided_cents: refundAmountCents,
          outcome: 'stripe_failed',
        },
        reason,
        ipAddress: ipAddress ?? undefined,
      });
      throw err;
    }

    await this.audit.write({
      adminUserId,
      action: 'admin.refund_adjudication.decide',
      targetType: 'refund_adjudication',
      targetId: adjudicationId,
      payload: {
        booking_id: adj.bookingId,
        decided_cents: result.refundedCents,
        total_refunded_cents: result.totalRefundedCents,
        outcome: 'settled',
      },
      reason,
      ipAddress: ipAddress ?? undefined,
    });

    this.logger.log(
      `Adjudication ${adjudicationId} settled: ${result.refundedCents} cents refunded on booking ${adj.bookingId}`,
    );
    return { ok: true, refundedCents: result.refundedCents };
  }
}
