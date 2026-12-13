import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  bookingAttentionSql,
  HOST_RESPONSE_TARGET_HOURS,
} from '../bookings/booking-attention';
import { ACTIVE_TICKET_STATUSES } from '../../contact/contact-ticket.constants';
import {
  AttentionGroup,
  AttentionItem,
  AttentionResponse,
  FIRST_RESPONSE_TARGET_HOURS,
} from './attention.types';

/** Anything older than this in a queue is critical rather than merely waiting. */
const STALE_HOURS = 24;

/** Converts a Postgres `oldest_hours` column (a numeric string, or null when
 *  the source timestamp is null or the query matched no rows) into a number,
 *  never coalescing an unknown age to zero — zero hours and "no age known"
 *  must stay distinguishable, since buildGroup treats a null differently from
 *  a real 0. */
export function toNullableHours(
  value: string | null | undefined,
): number | null {
  return value ? Number(value) : null;
}

/** Reduces the oldest_hours of several GROUP BY buckets to the single oldest
 *  age across all of them, or null when none of the buckets have a known age
 *  — a bucket with a null age must not drag the max down to zero. */
export function maxNullableHours(
  values: Array<string | null | undefined>,
): number | null {
  const known = values
    .map(toNullableHours)
    .filter((h): h is number => h !== null);
  return known.length ? Math.max(...known) : null;
}

/** The ID queue filters on `tab`, not `status`. These links used to send
 *  `?status=rejected`, which the page ignored, so every row opened Pending. */
export function identityBucketHref(bucket: string): string {
  const tab =
    bucket === 'awaiting_user'
      ? 'rejected'
      : bucket === 'stale_rejection'
        ? 'approved'
        : 'pending';
  return `/admin/verifications/id?tab=${tab}`;
}

export function buildGroup(input: {
  key: string;
  label: string;
  href: string;
  items: AttentionItem[];
  oldestHours: number | null;
}): AttentionGroup | null {
  const total = input.items.reduce((n, i) => n + i.count, 0);
  // An empty queue is not a zero to render — it is a row that should not exist.
  if (total === 0) return null;
  return {
    key: input.key,
    label: input.label,
    total,
    items: input.items.filter((i) => i.count > 0),
    oldest:
      input.oldestHours === null
        ? null
        : { hours: input.oldestHours, href: input.href },
    severity: (input.oldestHours ?? 0) >= STALE_HOURS ? 'critical' : 'warning',
    href: input.href,
  };
}

@Injectable()
export class AttentionService {
  constructor(private readonly dataSource: DataSource) {}

  async groups(): Promise<AttentionResponse> {
    const all = await Promise.all([
      this.identity(),
      this.listings(),
      this.checkr(),
      this.insurance(),
      this.reports(),
      this.support(),
      this.bookings(),
      this.payouts(),
      this.refunds(),
      this.cancellationPolicies(),
      this.reviews(),
    ]);
    // Critical first — the panel is read top-down and ranked, not alphabetical.
    const order: Record<string, number> = {
      critical: 0,
      warning: 1,
      normal: 2,
    };
    const groups = all
      .filter((g): g is AttentionGroup => g !== null)
      .sort(
        (a, b) => order[a.severity] - order[b.severity] || b.total - a.total,
      );
    return { groups };
  }

  private async identity(): Promise<AttentionGroup | null> {
    const rows = await this.dataSource.query<
      Array<{ bucket: string; n: string; oldest_hours: string | null }>
    >(
      `SELECT * FROM (
         SELECT CASE
                  WHEN v.status = 'pending' AND v.reviewed_at IS NULL THEN 'new'
                  WHEN v.status = 'pending' THEN 'manual'
                  WHEN v.status = 'rejected' THEN 'awaiting_user'
                  -- approve() never clears rejection_reason, so an approved row
                  -- still carrying one reads as rejected to anyone who opens it.
                  WHEN v.status = 'approved' AND v.rejection_reason IS NOT NULL THEN 'stale_rejection'
                END AS bucket,
                COUNT(*)::text AS n,
                ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(v.uploaded_at)) / 3600)::text AS oldest_hours
           FROM id_verifications v
           JOIN users u ON u.id = v.user_id AND u.deleted_at IS NULL
          WHERE v.status IN ('pending','rejected')
             OR (v.status = 'approved' AND v.rejection_reason IS NOT NULL)
          GROUP BY 1
       ) buckets
       -- A GROUP BY 1 query can't reference its own SELECT-list alias inside
       -- an ORDER BY expression (Postgres resolves it against the underlying
       -- columns, which fails since bucket isn't one) — the outer SELECT
       -- turns "bucket" into a real output column so this can order by it.
       ORDER BY CASE bucket
                  WHEN 'new' THEN 0
                  WHEN 'manual' THEN 1
                  WHEN 'awaiting_user' THEN 2
                  WHEN 'stale_rejection' THEN 3
                END`,
    );
    const label: Record<string, string> = {
      new: 'New',
      manual: 'Manual review',
      awaiting_user: 'Awaiting user',
      stale_rejection: 'Approved with a stale rejection',
    };
    // Only the pending buckets ('new', 'manual') are work sitting in front of
    // an admin. An old 'awaiting_user' row is waiting on the traveler to
    // re-upload, not on staff, and must not be able to make this group
    // critical on its own — the breakdown items below still show it, for the
    // verification strip's tooltip.
    const pendingBuckets = new Set(['new', 'manual']);
    return buildGroup({
      key: 'identity',
      label: 'Identity reviews',
      href: '/admin/verifications/id',
      items: rows
        .filter((r) => r.bucket)
        .map((r) => ({
          label: label[r.bucket] ?? r.bucket,
          count: Number(r.n),
          href: identityBucketHref(r.bucket),
        })),
      oldestHours: maxNullableHours(
        rows
          .filter((r) => pendingBuckets.has(r.bucket))
          .map((r) => r.oldest_hours),
      ),
    });
  }

  private async listings(): Promise<AttentionGroup | null> {
    const [row] = await this.dataSource.query<
      Array<{ n: string; oldest_hours: string | null }>
    >(
      `SELECT COUNT(*)::text AS n,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(submitted_at)) / 3600)::text AS oldest_hours
         FROM listings WHERE status = 'pending_approval'`,
    );
    return buildGroup({
      key: 'listings',
      label: 'Listings waiting',
      href: '/admin/listings',
      items: [
        {
          label: 'Pending approval',
          count: Number(row?.n ?? 0),
          href: '/admin/listings',
        },
      ],
      oldestHours: toNullableHours(row?.oldest_hours),
    });
  }

  private async checkr(): Promise<AttentionGroup | null> {
    const rows = await this.dataSource.query<
      Array<{ checkr_status: string; n: string; oldest_hours: string | null }>
    >(
      `SELECT u.checkr_status, COUNT(*)::text AS n,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(u.background_check_consented_at)) / 3600)::text AS oldest_hours
         FROM users u
        WHERE u.checkr_status IN ('pending','consider') AND u.deleted_at IS NULL
        GROUP BY 1
        ORDER BY 1`,
    );
    return buildGroup({
      key: 'checkr',
      label: 'Background checks',
      href: '/admin/verifications/checkr',
      items: rows.map((r) => ({
        label: r.checkr_status === 'consider' ? 'Needs a decision' : 'Pending',
        count: Number(r.n),
        href: `/admin/verifications/checkr?status=${r.checkr_status}`,
      })),
      oldestHours: maxNullableHours(rows.map((r) => r.oldest_hours)),
    });
  }

  private async insurance(): Promise<AttentionGroup | null> {
    const [row] = await this.dataSource.query<
      Array<{ n: string; oldest_hours: string | null }>
    >(
      // Mirrors the insurance queue's own predicate (admin-insurance.service.ts):
      // a pending profile with no uploaded document is waiting on the host to
      // submit one, not on a reviewer, so it must not inflate this count.
      `SELECT COUNT(*)::text AS n,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(profile_submitted_at)) / 3600)::text AS oldest_hours
         FROM business_profiles
        WHERE insurance_verification_status = 'pending'
          AND insurance_document_key IS NOT NULL`,
    );
    return buildGroup({
      key: 'insurance',
      label: 'Insurance',
      href: '/admin/verifications/insurance',
      items: [
        {
          label: 'Awaiting review',
          count: Number(row?.n ?? 0),
          href: '/admin/verifications/insurance',
        },
      ],
      oldestHours: toNullableHours(row?.oldest_hours),
    });
  }

  private async reports(): Promise<AttentionGroup | null> {
    const [row] = await this.dataSource.query<
      Array<{ n: string; repeats: string; oldest_hours: string | null }>
    >(
      `SELECT COUNT(*)::text AS n,
              COUNT(*) FILTER (WHERE pair.c > 1)::text AS repeats,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(r.created_at)) / 3600)::text AS oldest_hours
         FROM reports r
         LEFT JOIN LATERAL (
           SELECT COUNT(*) AS c FROM reports r2
            WHERE r2.reporter_id = r.reporter_id
              AND r2.reported_user_id = r.reported_user_id
         ) pair ON true
        WHERE r.status IN ('open','in_review')`,
    );
    const total = Number(row?.n ?? 0);
    const repeats = Number(row?.repeats ?? 0);
    const group = buildGroup({
      key: 'reports',
      label: 'Open reports',
      href: '/admin/verifications/reports',
      items: [
        {
          label: 'Open',
          count: total - repeats,
          href: '/admin/verifications/reports',
        },
        // A second complaint from the same reporter about the same person is a
        // different decision from a first one, and the queue never said so.
        {
          label: 'Repeat pair',
          count: repeats,
          href: '/admin/verifications/reports',
        },
      ],
      oldestHours: toNullableHours(row?.oldest_hours),
    });
    if (group && repeats > 0) group.severity = 'critical';
    return group;
  }

  /** Mirrors the contact queue's own default view — `ACTIVE_TICKET_STATUSES`
   *  is the one definition of "still open" shared with the admin queue and
   *  the requester API. */
  private async support(): Promise<AttentionGroup | null> {
    const [row] = await this.dataSource.query<
      Array<{
        breaching: string;
        waiting_on_user: string;
        total: string;
        oldest_hours: string | null;
      }>
    >(
      `SELECT COUNT(*) FILTER (
                WHERE first_response_at IS NULL
                  AND created_at < (now() AT TIME ZONE 'utc') - ($1 || ' hours')::interval
              )::text AS breaching,
              COUNT(*) FILTER (WHERE status::text = 'waiting_on_user')::text AS waiting_on_user,
              COUNT(*)::text AS total,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(created_at) FILTER (WHERE first_response_at IS NULL)) / 3600)::text AS oldest_hours
         FROM contact_queries
        WHERE status::text = ANY($2::text[])`,
      [FIRST_RESPONSE_TARGET_HOURS, ACTIVE_TICKET_STATUSES],
    );
    const breaching = Number(row?.breaching ?? 0);
    const waitingOnUser = Number(row?.waiting_on_user ?? 0);
    const total = Number(row?.total ?? 0);
    const group = buildGroup({
      key: 'support',
      label: 'Support tickets',
      href: '/admin/contact',
      items: [
        {
          label: `No reply in ${FIRST_RESPONSE_TARGET_HOURS}h`,
          count: breaching,
          href: '/admin/contact',
        },
        {
          label: 'Waiting on user',
          count: waitingOnUser,
          href: '/admin/contact',
        },
        {
          label: 'Awaiting RideJoy',
          count: Math.max(0, total - breaching - waitingOnUser),
          href: '/admin/contact',
        },
      ],
      oldestHours: toNullableHours(row?.oldest_hours),
    });
    if (group && breaching > 0) group.severity = 'critical';
    return group;
  }

  private async bookings(): Promise<AttentionGroup | null> {
    const [row] = await this.dataSource.query<
      Array<{ overdue: string; failed: string; any_n: string }>
    >(
      `SELECT COUNT(*) FILTER (WHERE ${bookingAttentionSql('host_overdue', 'b')})::text AS overdue,
              COUNT(*) FILTER (WHERE ${bookingAttentionSql('payment_failed', 'b')})::text AS failed,
              COUNT(*) FILTER (WHERE ${bookingAttentionSql('any', 'b')})::text AS any_n
         FROM bookings b`,
    );
    const failed = Number(row?.failed ?? 0);
    const group = buildGroup({
      key: 'bookings',
      label: 'Bookings',
      href: '/admin/bookings?attention=any',
      items: [
        {
          label: `Host has not responded in ${HOST_RESPONSE_TARGET_HOURS}h`,
          count: Number(row?.overdue ?? 0),
          href: '/admin/bookings?attention=host_overdue',
        },
        {
          label: 'Payment failed',
          count: failed,
          href: '/admin/bookings?attention=payment_failed',
        },
      ],
      oldestHours: null,
    });
    if (group) {
      // overdue + failed double-counts a booking that is both; any_n counts
      // it once, matching what `bookings?attention=any` actually lists.
      group.total = Number(row?.any_n ?? 0);
      if (failed > 0) group.severity = 'critical';
    }
    return group;
  }

  /** Mirrors the refund queue's default "Needs a decision" tab: pending and
   *  failed. A failed settlement still owes the traveler, so it counts too. */
  private async refunds(): Promise<AttentionGroup | null> {
    const rows = await this.dataSource.query<
      Array<{ status: string; n: string; oldest_hours: string | null }>
    >(
      `SELECT status::text AS status, COUNT(*)::text AS n,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(created_at)) / 3600)::text AS oldest_hours
         FROM booking_refund_adjudications
        WHERE status IN ('pending','failed')
        GROUP BY 1`,
    );
    const group = buildGroup({
      key: 'refunds',
      label: 'Refunds to decide',
      href: '/admin/refunds',
      items: rows.map((r) => ({
        label: r.status === 'failed' ? 'Failed, retry' : 'Awaiting a decision',
        count: Number(r.n),
        href: `/admin/refunds?tab=${r.status}`,
      })),
      oldestHours: maxNullableHours(rows.map((r) => r.oldest_hours)),
    });
    // Every row is a traveler's money held with no automatic release.
    if (group) group.severity = 'critical';
    return group;
  }

  private async cancellationPolicies(): Promise<AttentionGroup | null> {
    const [row] = await this.dataSource.query<
      Array<{ n: string; oldest_hours: string | null }>
    >(
      `SELECT COUNT(*)::text AS n,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(submitted_at)) / 3600)::text AS oldest_hours
         FROM cancellation_policies
        WHERE status = 'pending'`,
    );
    return buildGroup({
      key: 'cancellation_policies',
      label: 'Cancellation policies',
      href: '/admin/cancellation-policies',
      items: [
        {
          label: 'Awaiting review',
          count: Number(row?.n ?? 0),
          href: '/admin/cancellation-policies',
        },
      ],
      oldestHours: toNullableHours(row?.oldest_hours),
    });
  }

  /** Mirrors the reviews queue's own default view (`?status=pending,flagged`),
   *  which the queue accepts as a comma-separated list. */
  private async reviews(): Promise<AttentionGroup | null> {
    const rows = await this.dataSource.query<
      Array<{ status: string; n: string; oldest_hours: string | null }>
    >(
      `SELECT status::text AS status, COUNT(*)::text AS n,
              ROUND(EXTRACT(EPOCH FROM (now() AT TIME ZONE 'utc') - MIN(created_at)) / 3600)::text AS oldest_hours
         FROM reviews
        WHERE status IN ('pending','flagged')
        GROUP BY 1`,
    );
    const href = '/admin/reviews?status=pending,flagged';
    const label: Record<string, string> = {
      pending: 'Pending',
      flagged: 'Flagged',
    };
    return buildGroup({
      key: 'reviews',
      label: 'Reviews',
      href,
      items: rows.map((r) => ({
        label: label[r.status] ?? r.status,
        count: Number(r.n),
        href,
      })),
      oldestHours: maxNullableHours(rows.map((r) => r.oldest_hours)),
    });
  }

  /** No admin page lists payouts on their own, so a host's own page — whose
   *  Hosting tab shows that host's paid/failed payouts and last failure
   *  reason — is the record for a failed payout. Broken down one item per
   *  host, ordered by whoever has the most failures, rather than a single
   *  total with nowhere real to send an admin. */
  private async payouts(): Promise<AttentionGroup | null> {
    const rows = await this.dataSource.query<
      Array<{ host_id: string; email: string | null; n: string }>
    >(
      `SELECT p.host_id::text AS host_id, u.email AS email, COUNT(*)::text AS n
         FROM payouts p
         LEFT JOIN users u ON u.id = p.host_id
        WHERE p.status = 'failed'
        GROUP BY p.host_id, u.email
        ORDER BY COUNT(*) DESC, p.host_id`,
    );
    const items = rows.map((r) => ({
      label: r.email ?? 'Unknown host',
      count: Number(r.n),
      href: `/admin/users/${r.host_id}`,
    }));
    const group = buildGroup({
      key: 'payouts',
      label: 'Payouts',
      // The host with the most failures — the same row the breakdown ranks first.
      href: items[0]?.href ?? '',
      items,
      oldestHours: null,
    });
    if (group) group.severity = 'critical';
    return group;
  }
}
