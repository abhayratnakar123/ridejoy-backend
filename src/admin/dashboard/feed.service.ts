import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { bookingAttentionSql } from '../bookings/booking-attention';
import { ACTIVE_TICKET_STATUSES } from '../../contact/contact-ticket.constants';
import { compareFeed, feedPriority } from './feed.priority';
import type { FeedItem, FeedKind, FeedResponse } from './feed.types';

/** Hours since a UTC `timestamp without time zone` column, as SQL. */
const AGE = (col: string) =>
  `FLOOR(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - ${col}) / 3600)::int`;

interface Row {
  id: string;
  title: string;
  subtitle: string;
  age_hours: number;
  failed?: boolean;
  repeat?: boolean;
  host_id?: string;
  /** Support only: whether the ticket has never had a first reply. */
  awaiting_first?: boolean;
}

@Injectable()
export class FeedService {
  constructor(private readonly dataSource: DataSource) {}

  async items(limit: number): Promise<FeedResponse> {
    const sources = await Promise.all([
      // Narrower than identity()'s group predicate in attention.service.ts on
      // purpose: rejected ("awaiting user") rows wait on the user to
      // re-upload, and approved-with-stale-rejection rows are a data-fix
      // issue — neither is work in front of an admin, which is what this
      // feed lists. Matches the ID queue's own Pending tab.
      this.source(
        'identity',
        () => '/admin/verifications/id?tab=pending',
        `
        SELECT v.id::text AS id,
               CASE WHEN v.reviewed_at IS NULL THEN 'New ID to review' ELSE 'Manual ID review required' END AS title,
               'User · ' || COALESCE(u.email, 'unknown') AS subtitle,
               ${AGE('v.uploaded_at')} AS age_hours
          FROM id_verifications v
          JOIN users u ON u.id = v.user_id AND u.deleted_at IS NULL
         WHERE v.status = 'pending'
         ORDER BY v.uploaded_at ASC LIMIT $1`,
        limit,
      ),
      this.source(
        'listing',
        (r) => `/admin/listings/${r.id}`,
        `
        SELECT id::text AS id, 'Listing awaiting approval' AS title,
               'Listing · ' || COALESCE(title, 'Untitled') AS subtitle,
               ${AGE('COALESCE(submitted_at, created_at)')} AS age_hours
          FROM listings WHERE status = 'pending_approval'
         ORDER BY COALESCE(submitted_at, created_at) ASC LIMIT $1`,
        limit,
      ),
      this.source(
        'insurance',
        () => '/admin/verifications/insurance',
        `
        SELECT bp.id::text AS id, 'Insurance document to review' AS title,
               'Host · ' || COALESCE(u.email, 'unknown') AS subtitle,
               ${AGE('COALESCE(bp.profile_submitted_at, bp.created_at)')} AS age_hours
          FROM business_profiles bp
          LEFT JOIN users u ON u.id = bp.user_id
         WHERE bp.insurance_verification_status = 'pending'
           AND bp.insurance_document_key IS NOT NULL
         ORDER BY COALESCE(bp.profile_submitted_at, bp.created_at) ASC LIMIT $1`,
        limit,
      ),
      this.source(
        'report',
        (r) => `/admin/verifications/reports/${r.id}`,
        `
        SELECT r.id::text AS id,
               CASE WHEN pair.c > 1 THEN 'Repeat report' ELSE 'Open report' END AS title,
               'Report · ' || r.status::text AS subtitle,
               ${AGE('r.created_at')} AS age_hours,
               (pair.c > 1) AS repeat
          FROM reports r
          LEFT JOIN LATERAL (
            SELECT COUNT(*) AS c FROM reports r2
             WHERE r2.reporter_id = r.reporter_id AND r2.reported_user_id = r.reported_user_id
          ) pair ON true
         WHERE r.status IN ('open','in_review')
         -- Repeat pairs are always high priority; take them before the LIMIT
         -- so a queue with more than $1 rows can't drop a repeat behind a
         -- pile of older-but-lower-priority single reports.
         ORDER BY (pair.c > 1) DESC, r.created_at ASC LIMIT $1`,
        limit,
      ),
      this.source(
        'refund',
        (r) => `/admin/refunds/${r.id}`,
        `
        SELECT id::text AS id,
               CASE WHEN status = 'failed' THEN 'Refund failed, retry' ELSE 'Refund to decide' END AS title,
               'Booking · ' || booking_id::text AS subtitle,
               ${AGE('created_at')} AS age_hours,
               (status = 'failed') AS failed
          FROM booking_refund_adjudications
         WHERE status IN ('pending','failed')
         -- A failed refund is always high priority; take it before the LIMIT
         -- so a queue with more than $1 rows can't drop a failed refund
         -- behind a pile of older-but-lower-priority pending ones.
         ORDER BY (status = 'failed') DESC, created_at ASC LIMIT $1`,
        limit,
      ),
      // No admin page lists payouts on their own — a failed payout's record is
      // the host's own page (Hosting tab), so this links there rather than to
      // the disputed-bookings queue, which never lists a payout row.
      this.source(
        'payout',
        (r) => `/admin/users/${r.host_id}`,
        `
        SELECT p.id::text AS id, p.host_id::text AS host_id, 'Failed payout' AS title,
               'Payout · $' || TO_CHAR(p.amount_cents / 100.0, 'FM999999990.00') || ' · ' || COALESCE(u.email, 'unknown host') AS subtitle,
               ${AGE('p.requested_at')} AS age_hours,
               true AS failed
          FROM payouts p
          LEFT JOIN users u ON u.id = p.host_id
         WHERE p.status = 'failed'
         ORDER BY p.requested_at ASC LIMIT $1`,
        limit,
      ),
      // Mirrors support()'s group predicate (status::text = ANY the active
      // ticket statuses) in attention.service.ts — the one shared definition
      // of "still open" in ../../contact/contact-ticket.constants.
      this.source(
        'support',
        (r) => `/admin/contact/${r.id}`,
        `
        SELECT id::text AS id, COALESCE(subject, 'Support ticket') AS title,
               COALESCE(ticket_number, 'Ticket') || ' · ' || COALESCE(email, 'unknown') AS subtitle,
               ${AGE('created_at')} AS age_hours,
               (first_response_at IS NULL) AS awaiting_first
          FROM contact_queries
         WHERE status::text = ANY($2::text[])
         ORDER BY created_at ASC LIMIT $1`,
        limit,
        [ACTIVE_TICKET_STATUSES],
      ),
      this.source(
        'booking',
        (r) => `/admin/bookings/${r.id}`,
        `
        SELECT b.id::text AS id,
               CASE WHEN ${bookingAttentionSql('payment_failed', 'b')} THEN 'Payment failed'
                    ELSE 'Host has not responded' END AS title,
               'Booking · ' || COALESCE(u.email, 'unknown traveler') AS subtitle,
               ${AGE('b.created_at')} AS age_hours
          FROM bookings b
          LEFT JOIN users u ON u.id = b.traveler_id
         WHERE ${bookingAttentionSql('any', 'b')}
         ORDER BY b.created_at ASC LIMIT $1`,
        limit,
      ),
      this.source(
        'cancellation_policy',
        (r) => `/admin/cancellation-policies/${r.id}`,
        `
        SELECT cp.id::text AS id, 'Cancellation policy to review' AS title,
               'Host · ' || COALESCE(u.email, 'unknown') AS subtitle,
               ${AGE('cp.submitted_at')} AS age_hours
          FROM cancellation_policies cp
          LEFT JOIN users u ON u.id = cp.host_id
         WHERE cp.status = 'pending'
         ORDER BY cp.submitted_at ASC LIMIT $1`,
        limit,
      ),
    ]);
    return { items: sources.flat().sort(compareFeed).slice(0, limit) };
  }

  private async source(
    kind: FeedKind,
    href: (row: Row) => string,
    sql: string,
    limit: number,
    /** Extra positional params beyond `$1` (the limit) — e.g. the active
     *  ticket statuses the support source filters on as `$2`. */
    extraParams: unknown[] = [],
  ): Promise<FeedItem[]> {
    const rows = await this.dataSource.query<Row[]>(sql, [
      limit,
      ...extraParams,
    ]);
    return rows.map((r) => {
      const ageHours = Math.max(0, Number(r.age_hours));
      return {
        kind,
        id: r.id,
        title: r.title,
        subtitle: r.subtitle,
        href: href(r),
        ageHours,
        priority: feedPriority({
          kind,
          ageHours,
          failed: r.failed,
          repeat: r.repeat,
          awaitingFirstResponse: r.awaiting_first,
        }),
      };
    });
  }
}
