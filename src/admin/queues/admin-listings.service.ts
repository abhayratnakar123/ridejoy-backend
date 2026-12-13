import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Listing, ListingStatus } from '../../listings/entities/listing.entity';
import { Property } from '../../modules/properties/entities/property.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { ListListingsQueryDto } from './dto/list-listings.query.dto';
import { PropertiesService } from '../../modules/properties/properties.service';
import {
  buildPendingPolicyDetails,
  type PendingPolicyRef,
} from '../../modules/properties/cancellation-policy-gate';
import { ErrorMessages } from '../../common/constants/error-messages.constants';

/** A queue row with its owner resolved, so the reviewer can see whose listing
 *  this is without leaving the screen. */
export interface ListingQueueRow extends Listing {
  host: { id: string; email: string | null; name: string | null } | null;
}

/** `Listing.property` is a non-null relation on the entity, but `property_id`
 *  is nullable in practice — so the loaded property is overridden here rather
 *  than inherited. */
export interface ListingDetail extends Omit<ListingQueueRow, 'property'> {
  /** What the listing publishes, and what bookings actually reference. */
  property: Property | null;
  bookingCount: number;
  reviewCount: number;
}

@Injectable()
export class AdminListingsService {
  constructor(
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    private readonly audit: AuditLogService,
    private readonly propertiesSvc: PropertiesService,
  ) {}

  async queue(q: ListListingsQueryDto): Promise<{
    data: ListingQueueRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const limit = q.limit ?? 50;
    const statuses = (
      q.status && q.status.length > 0 ? q.status : ['pending_approval']
    ) as ListingStatus[];

    const qb = this.listings
      .createQueryBuilder('l')
      .where('l.status IN (:...statuses)', { statuses })
      .orderBy('l.submitted_at', 'DESC', 'NULLS LAST')
      .addOrderBy('l.id', 'DESC')
      .limit(limit + 1);

    if (q.hostId) qb.andWhere('l.host_id = :hostId', { hostId: q.hostId });
    if (q.q) qb.andWhere('l.title ILIKE :q', { q: `%${q.q}%` });

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    if (q.cursor) {
      const [submittedAt, id] = Buffer.from(q.cursor, 'base64')
        .toString('utf8')
        .split('|');
      qb.andWhere(
        "(COALESCE(l.submitted_at, 'epoch'::timestamp), l.id) < (COALESCE(CAST(:ts AS timestamp), 'epoch'::timestamp), CAST(:id AS uuid))",
        { ts: submittedAt || null, id },
      );
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? Buffer.from(
          `${data[data.length - 1].submittedAt?.toISOString() ?? ''}|${data[data.length - 1].id}`,
        ).toString('base64')
      : null;

    return { data: await this.withHosts(data), next_cursor, total };
  }

  /**
   * Attach the owner to each listing.
   *
   * Every other admin queue joins users for a name and email; this one returned
   * bare listings, so a reviewer approved or rejected a listing knowing only
   * its title. Done as a second batched query rather than a join so the entity
   * query and its keyset cursor stay exactly as they were.
   */
  private async withHosts(rows: Listing[]): Promise<ListingQueueRow[]> {
    const ids = [...new Set(rows.map((r) => r.hostId).filter(Boolean))];
    if (ids.length === 0) return rows.map((r) => ({ ...r, host: null }));

    const found: Array<{
      id: string;
      email: string | null;
      first_name: string | null;
      last_name: string | null;
    }> = await this.listings.manager.query(
      `SELECT id, email, first_name, last_name FROM users WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    const byId = new Map(found.map((u) => [u.id, u]));

    return rows.map((r) => {
      const u = byId.get(r.hostId);
      return {
        ...r,
        host: u
          ? {
              id: u.id,
              email: u.email,
              name:
                [u.first_name, u.last_name].filter(Boolean).join(' ').trim() ||
                null,
            }
          : null,
      };
    });
  }

  /**
   * One listing, with the property it publishes.
   *
   * The property is the real subject here, not the listing: there are 131
   * properties against 10 listings, every listing maps to exactly one property,
   * and every booking references a property rather than a listing. That is also
   * why booking rows so often had no listing to join — most properties have
   * never been published. The route is keyed on the listing id only because
   * that is the id every existing link already holds.
   */
  async detail(id: string): Promise<ListingDetail> {
    const listing = await this.listings.findOne({ where: { id } });
    if (!listing) throw new NotFoundException(`Listing ${id} not found`);

    const [withHost] = await this.withHosts([listing]);
    const property = listing.propertyId
      ? await this.properties.findOne({ where: { id: listing.propertyId } })
      : null;

    // Counts are against the property, since that is what a booking points at.
    const [bookingCount, reviewCount] = await Promise.all([
      property
        ? this.listings.manager.query<Array<{ n: string }>>(
            `SELECT COUNT(*)::text AS n FROM bookings WHERE property_id = $1`,
            [property.id],
          )
        : Promise.resolve([{ n: '0' }]),
      property
        ? this.listings.manager.query<Array<{ n: string }>>(
            `SELECT COUNT(*)::text AS n FROM reviews WHERE property_id = $1`,
            [property.id],
          )
        : Promise.resolve([{ n: '0' }]),
    ]);

    return {
      ...withHost,
      property,
      bookingCount: Number(bookingCount[0]?.n ?? 0),
      reviewCount: Number(reviewCount[0]?.n ?? 0),
    };
  }

  /**
   * `cancellationOverrideReason` publishes past an unreviewed cancellation
   * policy. Required only when one is pending; recorded in the audit log.
   */
  async approve(
    id: string,
    adminUserId: string,
    ipAddress: string | null,
    cancellationOverrideReason: string | null = null,
  ): Promise<void> {
    await this.updateStatus(
      id,
      'published',
      null,
      adminUserId,
      'admin.listing.approve',
      ipAddress,
      cancellationOverrideReason,
    );
  }

  async reject(
    id: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    await this.updateStatus(
      id,
      'rejected',
      reason,
      adminUserId,
      'admin.listing.reject',
      ipAddress,
    );
  }

  async requestChanges(
    id: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    await this.updateStatus(
      id,
      'changes_requested',
      reason,
      adminUserId,
      'admin.listing.request_changes',
      ipAddress,
    );
  }

  async unpublish(
    id: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    await this.updateStatus(
      id,
      'unpublished',
      reason,
      adminUserId,
      'admin.listing.unpublish',
      ipAddress,
    );
  }

  private async updateStatus(
    id: string,
    status: ListingStatus,
    reason: string | null,
    adminUserId: string,
    action: string,
    ipAddress: string | null,
    cancellationOverrideReason: string | null = null,
  ): Promise<void> {
    const existing = await this.listings.findOne({ where: { id } });
    if (!existing) throw new NotFoundException(`Listing ${id} not found`);

    /*
     * This is the OTHER door to `properties.status = 'active'`, so it carries
     * the same cancellation-policy gate as `PropertiesService.publish`.
     *
     * Not a hard block, though: admins are the people who approve policies, so
     * a stuck policy queue must never deadlock the listings queue. A reason
     * unlocks it, and the reason goes in the audit log.
     */
    let pendingPolicy: PendingPolicyRef | null = null;
    if (status === 'published' && existing.propertyId) {
      pendingPolicy =
        await this.propertiesSvc.findPendingListingCancellationPolicy(
          existing.propertyId,
        );
      if (pendingPolicy && !cancellationOverrideReason) {
        throw new ConflictException({
          message: ErrorMessages.CANCELLATION_POLICY_PENDING_REVIEW,
          details: {
            ...buildPendingPolicyDetails(pendingPolicy),
            overridable: true,
            overrideField: 'cancellation_override_reason',
          },
        });
      }
    }

    await this.listings.update({ id }, { status, adminNotes: reason });
    if (existing.propertyId) {
      const property = await this.properties.findOne({
        where: { id: existing.propertyId },
        select: ['id', 'status'],
      });
      /*
       * Everything that is not `published` used to map to `inactive`, which
       * silently demoted a listing parked at `pending_review` waiting on its
       * policy. Leave a parked listing parked; only an explicit publish or a
       * genuine takedown should move it.
       */
      if (property && property.status !== 'pending_review') {
        await this.properties.update(
          { id: existing.propertyId },
          { status: status === 'published' ? 'active' : 'inactive' },
        );
      } else if (property && status === 'published') {
        await this.properties.update(
          { id: existing.propertyId },
          { status: 'active', publishedAt: new Date() },
        );
      }
    }

    await this.audit.write({
      adminUserId,
      action,
      targetType: 'listing',
      targetId: id,
      reason: reason ?? cancellationOverrideReason ?? undefined,
      payload: pendingPolicy
        ? {
            cancellation_policy_gate: 'overridden',
            pending_policy_id: pendingPolicy.id,
            pending_policy_version: pendingPolicy.version,
            override_reason: cancellationOverrideReason,
          }
        : undefined,
      ipAddress: ipAddress ?? undefined,
    });
  }
}
