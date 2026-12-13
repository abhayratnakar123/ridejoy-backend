import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  CancellationPolicy,
  CancellationPolicyScope,
  CancellationPolicyStatus,
} from '../../modules/cancellation-policies/entities/cancellation-policy.entity';
import { Property } from '../../modules/properties/entities/property.entity';
import { PropertiesService } from '../../modules/properties/properties.service';
import { User } from '../../users/entities/user.entity';
import { EmailService } from '../../services/email/email.service';
import { PushService } from '../../services/push/push.service';
import { AuditLogService } from '../audit/audit-log.service';
import {
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/keyset-cursor';

export interface CancellationPolicyRow {
  policyId: string;
  scope: CancellationPolicyScope;
  /** Null on an account-wide policy. */
  propertyId: string | null;
  propertyTitle: string | null;
  hostId: string | null;
  hostEmail: string | null;
  hostFirstName: string | null;
  hostLastName: string | null;
  version: number;
  status: CancellationPolicyStatus;
  tiers: { daysBefore: number; refundPercent: number }[];
  notes: string | null;
  nonRefundableDepositCents: number;
  submittedAt: Date;
}

/**
 * Admin review of host-submitted cancellation policies.
 *
 * Approving is what puts a policy into force: it supersedes the previous
 * approved version and points `properties.cancellation_policy_id` at the new
 * one, in a single transaction, so a listing is never briefly governed by two
 * policies or none.
 */
@Injectable()
export class AdminCancellationPoliciesService {
  private readonly logger = new Logger(AdminCancellationPoliciesService.name);

  constructor(
    @InjectRepository(CancellationPolicy)
    private readonly policies: Repository<CancellationPolicy>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    // Reused so the release path re-runs the exact verification checks
    // publishing would have run.
    private readonly propertiesSvc: PropertiesService,
    private readonly email: EmailService,
    private readonly push: PushService,
    private readonly audit: AuditLogService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Submissions awaiting review, oldest first (FIFO — a host who submitted
   * yesterday should not be overtaken by one who submitted today).
   *
   * Keyset-paginated on `(submitted_at, id)`, which is non-null and unique
   * together. The cursor is the base64 of `"<iso timestamp>|<id>"`; the
   * timestamp is serialized with `toISOString()` rather than `String(date)`
   * because the latter produces a format Postgres cannot cast back, which
   * silently breaks the second page.
   */
  async queue(
    statuses: CancellationPolicyStatus[] = ['pending'],
    cursor?: string,
    limit = 50,
    search?: string,
    scope?: CancellationPolicyScope,
  ): Promise<{
    data: CancellationPolicyRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const qb = this.policies
      .createQueryBuilder('p')
      // `host_id` is on the row for both scopes, so the host no longer has to
      // be reached through the property — which an account-wide policy has not
      // got.
      .leftJoin(User, 'u', 'u.id = p.host_id')
      .leftJoin(Property, 'pr', 'pr.id = p.property_id')
      .select([
        'p.id AS "policyId"',
        'p.scope AS "scope"',
        'p.property_id AS "propertyId"',
        'pr.title AS "propertyTitle"',
        'p.host_id AS "hostId"',
        'u.email AS "hostEmail"',
        'u.first_name AS "hostFirstName"',
        'u.last_name AS "hostLastName"',
        'p.version AS "version"',
        'p.status AS "status"',
        'p.tiers AS "tiers"',
        'p.notes AS "notes"',
        'p.non_refundable_deposit_cents AS "nonRefundableDepositCents"',
        'p.submitted_at AS "submittedAt"',
      ])
      .where('p.status IN (:...statuses)', { statuses })
      .orderBy('p.submitted_at', 'DESC')
      .addOrderBy('p.id', 'DESC')
      .take(limit + 1);

    if (scope) {
      qb.andWhere('p.scope = :scope', { scope });
    }

    if (search) {
      qb.andWhere(
        '(pr.title ILIKE :search OR u.email ILIKE :search OR u.first_name ILIKE :search OR u.last_name ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    // Total for the current filters, counted before the cursor clause so it
    // holds steady as the admin pages forward.
    const total = await qb.clone().getCount();

    if (cursor) {
      const decoded = decodeCursor(cursor);
      const ts = decoded?.ts;
      const id = decoded?.id;
      qb.andWhere(
        '(p.submitted_at, p.id) < (CAST(:ts AS timestamp), CAST(:id AS uuid))',
        { ts, id },
      );
    }

    const rows = await qb.getRawMany<CancellationPolicyRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    const next_cursor =
      hasMore && last ? encodeCursor(last.submittedAt, last.policyId) : null;
    return { data, next_cursor, total };
  }

  /**
   * One submission with the context an admin needs to judge it: the listing,
   * the host, and the version currently in force so the two can be compared.
   */
  async detail(policyId: string) {
    const policy = await this.policies.findOne({
      where: { id: policyId },
      relations: ['property'],
    });
    if (!policy) {
      throw new NotFoundException(`Cancellation policy ${policyId} not found`);
    }

    // What this submission would replace, looked up at its own level — an
    // account policy replaces the host's, a listing policy replaces that
    // listing's.
    const current = await this.policies.findOne({
      where:
        policy.scope === CancellationPolicyScope.host
          ? {
              hostId: policy.hostId,
              scope: CancellationPolicyScope.host,
              status: CancellationPolicyStatus.approved,
            }
          : {
              propertyId: policy.propertyId!,
              scope: CancellationPolicyScope.listing,
              status: CancellationPolicyStatus.approved,
            },
    });

    return {
      id: policy.id,
      scope: policy.scope,
      // What the admin is actually deciding on — an account-wide policy is a
      // much larger approval than one listing's, and the screen should say so.
      scopeLabel:
        policy.scope === CancellationPolicyScope.host
          ? 'Account-wide default'
          : (policy.property?.title ?? 'Single listing'),
      propertyId: policy.propertyId,
      propertyTitle: policy.property?.title ?? null,
      /**
       * `pending_review` means the listing is parked waiting on exactly this
       * decision and goes live the moment it is approved. The reviewer should
       * know that before they click, because it turns a terms decision into a
       * publish decision.
       */
      listingStatus: policy.property?.status ?? null,
      hostId: policy.hostId,
      version: policy.version,
      status: policy.status,
      tiers: policy.tiers,
      notes: policy.notes,
      nonRefundableDepositCents: policy.nonRefundableDepositCents,
      submittedAt: policy.submittedAt?.toISOString() ?? null,
      reviewedAt: policy.reviewedAt?.toISOString() ?? null,
      rejectionReason: policy.rejectionReason,
      // What this submission would replace — null on a listing's first policy.
      currentlyApproved:
        current && current.id !== policy.id
          ? {
              id: current.id,
              version: current.version,
              tiers: current.tiers,
              notes: current.notes,
              nonRefundableDepositCents: current.nonRefundableDepositCents,
            }
          : null,
    };
  }

  /**
   * Approves a submission and puts it into force.
   *
   * Approval IS attachment — there is no separate activate step, because an
   * approved-but-unattached policy would be a state nobody could explain.
   * Bookings already taken are unaffected: they carry their own snapshot.
   */
  async approve(
    policyId: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const { scope, propertyId } = await this.dataSource.transaction(
      async (manager) => {
        const repo = manager.getRepository(CancellationPolicy);
        const policy = await repo.findOne({ where: { id: policyId } });
        if (!policy) {
          throw new NotFoundException(
            `Cancellation policy ${policyId} not found`,
          );
        }
        if (policy.status !== CancellationPolicyStatus.pending) {
          throw new ConflictException(
            `Cancellation policy ${policyId} is ${policy.status}, not pending review`,
          );
        }

        await this.putPolicyInForce(manager, policy, adminUserId);

        return { scope: policy.scope, propertyId: policy.propertyId };
      },
    );

    /*
     * Release a listing that was parked waiting on exactly this approval.
     *
     * Deliberately listing-scope only. A host-scope approval governs every
     * listing on the account, and fanning out from here would publish a whole
     * portfolio from a screen captioned "Account-wide default" — the admin
     * reviewed a tier table, not N listings. A listing-scope approval is the
     * opposite: it concerns precisely the one listing in front of them.
     *
     * Safe because parking only happens inside `publish()`, i.e. the host
     * already passed ownership and verification. Those are re-checked anyway
     * in case verification lapsed while the policy sat in the queue; if it did,
     * the listing stays parked rather than going live unverified.
     */
    let autoPublished: boolean | null = null;
    if (scope === CancellationPolicyScope.listing && propertyId) {
      autoPublished = await this.propertiesSvc.releaseParkedListing(propertyId);
    }

    await this.audit.write({
      adminUserId,
      action: 'admin.cancellation_policy.approve',
      targetType: 'cancellation_policy',
      targetId: policyId,
      payload: {
        scope,
        ...(autoPublished === null ? {} : { auto_published: autoPublished }),
      },
      ipAddress: ipAddress ?? undefined,
    });
  }

  /**
   * Marks one policy approved and attaches it at its own level.
   *
   * The single way a policy comes into force, shared by admin review and
   * admin authoring — otherwise a policy an admin wrote themselves could take
   * a different route to "live" than one they approved, and only one of the
   * two would remember to supersede what it replaced.
   *
   * Must run inside a transaction: retiring the previous approved row and
   * promoting this one are two writes that the partial unique indexes
   * (`one approved row per host`, `per listing`) will not tolerate being
   * interleaved.
   */
  private async putPolicyInForce(
    manager: EntityManager,
    policy: CancellationPolicy,
    adminUserId: string,
  ): Promise<void> {
    const repo = manager.getRepository(CancellationPolicy);

    // Retire the version currently in force at THIS level before promoting the
    // new one — the partial unique indexes allow only one approved row per
    // host and per listing.
    await repo.update(
      policy.scope === CancellationPolicyScope.host
        ? {
            hostId: policy.hostId,
            scope: CancellationPolicyScope.host,
            status: CancellationPolicyStatus.approved,
          }
        : {
            propertyId: policy.propertyId!,
            scope: CancellationPolicyScope.listing,
            status: CancellationPolicyStatus.approved,
          },
      { status: CancellationPolicyStatus.superseded },
    );

    await repo.update(
      { id: policy.id },
      {
        status: CancellationPolicyStatus.approved,
        reviewedAt: new Date(),
        reviewedByAdminId: adminUserId,
        rejectionReason: null,
      },
    );

    // Attach it at its own level. A host approval moves ONLY the host's
    // pointer — no property is touched, which is exactly what keeps existing
    // listings frozen on the version they were created under. Rolling the new
    // default out to them is the host's separate apply-to-all call.
    if (policy.scope === CancellationPolicyScope.host) {
      await manager.update(
        User,
        { id: policy.hostId },
        { defaultCancellationPolicyId: policy.id },
      );
    } else {
      await manager.update(
        Property,
        { id: policy.propertyId! },
        {
          cancellationPolicyId: policy.id,
          cancellationPreset: null,
          cancellationPolicySource: 'override',
        },
      );
    }
  }

  /**
   * Writes a policy on a host's behalf and puts it straight into force.
   *
   * No review step: the author IS the reviewer, so routing it through the
   * pending queue would only ask an admin to approve their own work. The audit
   * row says `authored: true` so the two are distinguishable afterwards.
   *
   * Any submission the host had open at this level is withdrawn first —
   * leaving it pending would invite an admin to approve a ladder that has
   * already been overruled, and the partial unique index would reject the
   * attempt anyway.
   */
  async authorPolicy(
    params: {
      scope: CancellationPolicyScope;
      hostId: string;
      propertyId?: string | null;
      tiers: { daysBefore: number; refundPercent: number }[];
      notes?: string | null;
      nonRefundableDepositCents?: number;
    },
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<{ ok: true; policyId: string; version: number }> {
    const isListing = params.scope === CancellationPolicyScope.listing;
    if (isListing && !params.propertyId) {
      throw new ConflictException(
        'A listing-scope policy needs a property to attach to',
      );
    }

    const created = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CancellationPolicy);
      const scopeWhere = isListing
        ? {
            propertyId: params.propertyId!,
            scope: CancellationPolicyScope.listing,
          }
        : { hostId: params.hostId, scope: CancellationPolicyScope.host };

      // Withdraw whatever the host had in review at this level.
      await repo.delete({
        ...scopeWhere,
        status: CancellationPolicyStatus.pending,
      });

      const latest = await repo.findOne({
        where: scopeWhere,
        order: { version: 'DESC' },
      });

      const policy = await repo.save(
        repo.create({
          scope: params.scope,
          hostId: params.hostId,
          propertyId: isListing ? params.propertyId! : null,
          version: (latest?.version ?? 0) + 1,
          status: CancellationPolicyStatus.pending,
          tiers: params.tiers,
          notes: params.notes ?? null,
          nonRefundableDepositCents: params.nonRefundableDepositCents ?? 0,
          submittedAt: new Date(),
        }),
      );

      await this.putPolicyInForce(manager, policy, adminUserId);
      return policy;
    });

    // An admin-authored listing policy releases a parked listing exactly as an
    // approval does — it is the same event from the listing's point of view.
    let autoPublished: boolean | null = null;
    if (isListing && params.propertyId) {
      autoPublished = await this.propertiesSvc.releaseParkedListing(
        params.propertyId,
      );
    }

    await this.audit.write({
      adminUserId,
      action: 'admin.cancellation_policy.author',
      targetType: 'cancellation_policy',
      targetId: created.id,
      payload: {
        scope: params.scope,
        authored: true,
        host_id: params.hostId,
        property_id: params.propertyId ?? null,
        version: created.version,
        ...(autoPublished === null ? {} : { auto_published: autoPublished }),
      },
      ipAddress: ipAddress ?? undefined,
    });

    return { ok: true, policyId: created.id, version: created.version };
  }

  /**
   * Rejects a submission. Whatever was in force stays in force — the listing
   * is never left without a policy because a proposal was turned down.
   */
  async reject(
    policyId: string,
    reason: string,
    adminUserId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const policy = await this.policies.findOne({ where: { id: policyId } });
    if (!policy) {
      throw new NotFoundException(`Cancellation policy ${policyId} not found`);
    }
    if (policy.status !== CancellationPolicyStatus.pending) {
      throw new ConflictException(
        `Cancellation policy ${policyId} is ${policy.status}, not pending review`,
      );
    }

    await this.policies.update(
      { id: policyId },
      {
        status: CancellationPolicyStatus.rejected,
        reviewedAt: new Date(),
        reviewedByAdminId: adminUserId,
        rejectionReason: reason,
      },
    );

    await this.audit.write({
      adminUserId,
      action: 'admin.cancellation_policy.reject',
      targetType: 'cancellation_policy',
      targetId: policyId,
      reason,
      ipAddress: ipAddress ?? undefined,
    });

    await this.notifyHostOfRejection(policy, reason);
  }

  /**
   * Tells the host their policy was turned down, and what it means for them.
   *
   * Without this the reason sits in the database until the host happens to
   * open the policy screen — and if the listing was parked waiting on the
   * review, it stays invisible in the meantime with no explanation. A
   * rejection nobody is told about is indistinguishable from being ignored.
   *
   * Best-effort by contract. The rejection is already committed and audited by
   * the time this runs, so a mail or push failure must not surface as a failed
   * decision to the admin.
   */
  private async notifyHostOfRejection(
    policy: CancellationPolicy,
    reason: string,
  ): Promise<void> {
    try {
      const [host, property] = await Promise.all([
        this.users.findOne({
          where: { id: policy.hostId },
          select: [
            'id',
            'email',
            'firstName',
            'preferredName',
            'defaultCancellationPreset',
          ],
        }),
        policy.propertyId
          ? this.properties.findOne({
              where: { id: policy.propertyId },
              select: ['id', 'title', 'status'],
            })
          : Promise.resolve(null),
      ]);
      if (!host) return;

      /*
       * The distinction the whole message turns on: a parked listing is not
       * taking bookings and needs the host to act, while an account-wide
       * rejection changes nothing that is currently live.
       */
      const listingIsParked = property?.status === 'pending_review';
      const hostName = host.preferredName || host.firstName || 'there';

      if (host.email) {
        await this.email.sendCancellationPolicyRejected(host.email, {
          hostName,
          reason,
          propertyTitle: property?.title ?? null,
          currentPreset: host.defaultCancellationPreset ?? 'flexible',
          listingIsParked,
          viewUrl: null,
        });
      }

      await this.push.sendToUser(host.id, {
        title: listingIsParked
          ? 'Your listing is waiting on you'
          : 'About your cancellation policy',
        body: listingIsParked
          ? `${property?.title ?? 'Your listing'} isn't live yet — update your cancellation policy and it publishes automatically.`
          : 'We couldn’t approve your custom cancellation policy. Tap to see what to change.',
      });
    } catch (err) {
      this.logger.warn(
        `Cancellation policy ${policy.id} rejected but the host was not notified: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
