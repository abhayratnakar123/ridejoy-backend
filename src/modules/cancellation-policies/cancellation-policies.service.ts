import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Property } from '../properties/entities/property.entity';
import { PropertiesService } from '../properties/properties.service';
import { User } from '../../users/entities/user.entity';
import {
  CancellationPolicy,
  CancellationPolicyScope,
  CancellationPolicyStatus,
} from './entities/cancellation-policy.entity';
import { SubmitCancellationPolicyDto } from './dto/submit-cancellation-policy.dto';
import {
  CancellationPreset,
  depositCentsFromRules,
  normalizeTiers,
  PolicySources,
} from '../../bookings/cancellation-policy';

/**
 * Host-side management of cancellation policies at both levels.
 *
 * A host sets an account-wide default from their profile; every listing they
 * create freezes that default at creation. A listing may then override it.
 * Nothing here takes effect until an admin approves it — see
 * `AdminCancellationPoliciesService`, where approval is also what attaches a
 * policy to its level.
 *
 * ## The invariant every method here has to respect
 *
 * `properties.cancellation_policy_id` does NOT mean "this listing has its own
 * policy". It means "the policy row in force for this listing", which is very
 * often a SHARED `scope: 'host'` row that several listings point at.
 *
 * So no listing-scope mutation may ever be predicated on that pointer's id.
 * Superseding `{ id: property.cancellationPolicyId }` while clearing one
 * listing's override would retire the host's policy for every other listing
 * frozen on it. Every such write below is predicated on
 * `{ propertyId, scope: 'listing' }` instead.
 */
@Injectable()
export class CancellationPoliciesService {
  private readonly logger = new Logger(CancellationPoliciesService.name);

  constructor(
    @InjectRepository(CancellationPolicy)
    private readonly policyRepo: Repository<CancellationPolicy>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly propertiesService: PropertiesService,
    private readonly dataSource: DataSource,
  ) {}

  // ─── SHARED RESOLUTION ──────────────────────────────────────────────────────

  /**
   * Loads every rung of the policy chain for one property, in the shape the
   * engine's `resolveEffectivePolicy` expects.
   *
   * The listing's frozen pointer is accepted in `approved` OR `superseded`
   * state: a listing stays pointed at the version it was created under even
   * after the host approves a newer one, and that older row is legitimately
   * the terms in force for it. Only `rejected` disqualifies. The host default,
   * by contrast, must be currently `approved`.
   *
   * Every consumer goes through here rather than hand-rolling the lookup, so
   * the `superseded`-is-valid rule cannot be forgotten in one place.
   */
  async loadSources(
    property: Property,
    manager?: EntityManager,
  ): Promise<PolicySources> {
    const policies = manager
      ? manager.getRepository(CancellationPolicy)
      : this.policyRepo;
    const users = manager ? manager.getRepository(User) : this.userRepo;

    const listingPolicy = property.cancellationPolicyId
      ? await policies.findOne({
          where: {
            id: property.cancellationPolicyId,
            status: In([
              CancellationPolicyStatus.approved,
              CancellationPolicyStatus.superseded,
            ]),
          },
        })
      : null;

    const owner = property.ownerId
      ? await users.findOne({
          where: { id: property.ownerId },
          select: [
            'id',
            'defaultCancellationPreset',
            'defaultCancellationPolicyId',
          ],
        })
      : null;

    const hostPolicy = owner?.defaultCancellationPolicyId
      ? await policies.findOne({
          where: {
            id: owner.defaultCancellationPolicyId,
            status: CancellationPolicyStatus.approved,
          },
        })
      : null;

    return {
      listingPolicy,
      listingPreset: property.cancellationPreset ?? null,
      rules: property.rules ?? null,
      hostPolicy,
      hostPreset: owner?.defaultCancellationPreset ?? null,
    };
  }

  // ─── HOST LEVEL ─────────────────────────────────────────────────────────────

  /** The account-wide editor state, plus what a rollout would affect. */
  async getForHost(hostId: string) {
    const [user, versions, counts] = await Promise.all([
      this.userRepo.findOne({ where: { id: hostId } }),
      this.policyRepo.find({
        where: { hostId, scope: CancellationPolicyScope.host },
        order: { version: 'DESC' },
      }),
      this.listingCounts(hostId),
    ]);
    if (!user) throw new NotFoundException('Host not found');

    const active =
      versions.find(
        (v) =>
          v.id === user.defaultCancellationPolicyId &&
          v.status === CancellationPolicyStatus.approved,
      ) ?? null;
    const pending =
      versions.find((v) => v.status === CancellationPolicyStatus.pending) ??
      null;
    const lastRejected =
      versions.find((v) => v.status === CancellationPolicyStatus.rejected) ??
      null;

    return {
      mode: active ? 'custom' : 'preset',
      preset: user.defaultCancellationPreset,
      active: active ? this.toResponse(active) : null,
      pending: pending ? this.toResponse(pending) : null,
      lastRejected: lastRejected ? this.toResponse(lastRejected) : null,
      history: versions.map((v) => this.toResponse(v)),
      listingCounts: counts,
      // A rollout is only meaningful once there is something approved to roll
      // out and at least one listing still following the account default.
      canApplyToAll: counts.inheriting > 0,
    };
  }

  /**
   * Sets the account-wide preset.
   *
   * Deliberately does NOT detach an approved custom default: the preset is the
   * standing fallback that applies while a custom policy is under review or
   * after one is rejected. Use `revertHostToPreset` to actually stand down a
   * custom default.
   */
  async setHostPreset(hostId: string, preset: CancellationPreset) {
    await this.userRepo.update(
      { id: hostId },
      { defaultCancellationPreset: preset },
    );
    return this.getForHost(hostId);
  }

  /** Submits a new account-wide custom default for review. */
  async submitForHost(hostId: string, dto: SubmitCancellationPolicyDto) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CancellationPolicy);

      const existingPending = await repo.findOne({
        where: {
          hostId,
          scope: CancellationPolicyScope.host,
          status: CancellationPolicyStatus.pending,
        },
      });
      if (existingPending) {
        throw new ConflictException(
          'You already have a cancellation policy awaiting review. Edit or withdraw it first.',
        );
      }

      return repo.save(
        repo.create({
          scope: CancellationPolicyScope.host,
          hostId,
          propertyId: null,
          version: await this.nextVersion(repo, {
            hostId,
            scope: CancellationPolicyScope.host,
          }),
          status: CancellationPolicyStatus.pending,
          tiers: normalizeTiers(dto.tiers),
          notes: dto.notes ?? null,
          nonRefundableDepositCents: dto.nonRefundableDepositCents ?? 0,
          submittedAt: new Date(),
        }),
      );
    });

    this.logger.log(
      `Account cancellation policy v${saved.version} submitted by host ${hostId}`,
    );
    return this.toResponse(saved);
  }

  async updateHostPending(hostId: string, dto: SubmitCancellationPolicyDto) {
    const pending = await this.policyRepo.findOne({
      where: {
        hostId,
        scope: CancellationPolicyScope.host,
        status: CancellationPolicyStatus.pending,
      },
    });
    if (!pending) {
      throw new NotFoundException(
        'No account cancellation policy is awaiting review',
      );
    }
    return this.toResponse(await this.applyEdit(pending, dto));
  }

  async withdrawHostPending(hostId: string) {
    const pending = await this.policyRepo.findOne({
      where: {
        hostId,
        scope: CancellationPolicyScope.host,
        status: CancellationPolicyStatus.pending,
      },
    });
    if (!pending) {
      throw new NotFoundException(
        'No account cancellation policy is awaiting review',
      );
    }
    await this.policyRepo.delete({ id: pending.id });
    return { success: true };
  }

  /**
   * Stands the account default down to the chosen preset.
   *
   * Touches no listing. Listings frozen on the retired row keep pointing at
   * it — it becomes `superseded`, which the resolver still accepts — so their
   * travelers' terms do not change under them. Moving those listings is the
   * separate, explicit `applyToAllListings` call.
   */
  async revertHostToPreset(hostId: string) {
    const user = await this.userRepo.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('Host not found');
    if (!user.defaultCancellationPolicyId) {
      throw new ConflictException(
        'Your account is already using a standard cancellation policy',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CancellationPolicy,
        {
          hostId,
          scope: CancellationPolicyScope.host,
          status: CancellationPolicyStatus.approved,
        },
        { status: CancellationPolicyStatus.superseded },
      );
      await manager.update(
        User,
        { id: hostId },
        { defaultCancellationPolicyId: null },
      );
    });

    this.logger.log(`Host ${hostId} reverted account policy to preset`);
    return this.getForHost(hostId);
  }

  /**
   * Rolls the current account default out to every listing still following it.
   *
   * Only listings with `cancellationPolicySource = 'inherited'` move — a
   * listing the host deliberately overrode is reported in `skipped` and left
   * alone. One UPDATE, so a host with 200 listings costs one statement.
   */
  async applyToAllListings(hostId: string) {
    const user = await this.userRepo.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('Host not found');

    const policy = user.defaultCancellationPolicyId
      ? await this.policyRepo.findOne({
          where: {
            id: user.defaultCancellationPolicyId,
            status: CancellationPolicyStatus.approved,
          },
        })
      : null;

    if (user.defaultCancellationPolicyId && !policy) {
      throw new ConflictException(
        'Your cancellation policy is still under review — it cannot be applied to your listings yet.',
      );
    }

    const before = await this.listingCounts(hostId);

    await this.propertyRepo.update(
      { ownerId: hostId, cancellationPolicySource: 'inherited' },
      policy
        ? { cancellationPolicyId: policy.id, cancellationPreset: null }
        : {
            cancellationPolicyId: null,
            cancellationPreset: user.defaultCancellationPreset,
          },
    );

    this.logger.log(
      `Host ${hostId} applied account policy to ${before.inheriting} listing(s)`,
    );
    return { updated: before.inheriting, skipped: before.overridden };
  }

  // ─── LISTING LEVEL ──────────────────────────────────────────────────────────

  private async requireManageableProperty(
    propertyId: string,
    userId: string,
  ): Promise<Property> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Listing not found');
    await this.propertiesService.checkOwnershipOrCoHost(property, userId);
    return property;
  }

  /** What is in force on one listing, where it came from, and what it could be. */
  async getForListing(propertyId: string, userId: string) {
    const property = await this.requireManageableProperty(propertyId, userId);

    const [sources, versions] = await Promise.all([
      this.loadSources(property),
      this.policyRepo.find({
        where: { propertyId, scope: CancellationPolicyScope.listing },
        order: { version: 'DESC' },
      }),
    ]);

    const active =
      versions.find((v) => v.status === CancellationPolicyStatus.approved) ??
      null;
    const pending =
      versions.find((v) => v.status === CancellationPolicyStatus.pending) ??
      null;
    /*
     * Matches what `getForHost` already returns. It matters more here: a
     * pending listing policy parks the listing at `pending_review`, so after a
     * rejection the host is looking at a listing that will not publish and
     * needs to be told why right on this screen.
     */
    const lastRejected =
      versions.find((v) => v.status === CancellationPolicyStatus.rejected) ??
      null;

    // The host has moved on since this listing was frozen — the app can offer
    // to adopt the newer version.
    const hostDefaultHasMoved =
      !!sources.hostPolicy &&
      !!sources.listingPolicy &&
      sources.hostPolicy.id !== sources.listingPolicy.id;

    return {
      source: property.cancellationPolicySource,
      preset: property.cancellationPreset,
      hostDefault: {
        mode: sources.hostPolicy ? 'custom' : 'preset',
        preset: sources.hostPreset ?? 'flexible',
        tiers: sources.hostPolicy?.tiers ?? null,
        notes: sources.hostPolicy?.notes ?? null,
      },
      hostDefaultHasMoved,
      active: active ? this.toResponse(active) : null,
      pending: pending ? this.toResponse(pending) : null,
      lastRejected: lastRejected ? this.toResponse(lastRejected) : null,
      history: versions.map((v) => this.toResponse(v)),
    };
  }

  /** Submits a listing-specific custom policy for review. */
  async submitForListing(
    propertyId: string,
    userId: string,
    dto: SubmitCancellationPolicyDto,
  ) {
    const property = await this.requireManageableProperty(propertyId, userId);

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CancellationPolicy);

      const existingPending = await repo.findOne({
        where: {
          propertyId,
          scope: CancellationPolicyScope.listing,
          status: CancellationPolicyStatus.pending,
        },
      });
      if (existingPending) {
        throw new ConflictException(
          'This listing already has a cancellation policy awaiting review. Edit or withdraw it first.',
        );
      }

      return repo.save(
        repo.create({
          scope: CancellationPolicyScope.listing,
          // Denormalized from the property so the admin queue and "all my
          // policies" never have to join through `properties`.
          hostId: property.ownerId,
          propertyId,
          version: await this.nextVersion(repo, {
            propertyId,
            scope: CancellationPolicyScope.listing,
          }),
          status: CancellationPolicyStatus.pending,
          tiers: normalizeTiers(dto.tiers),
          notes: dto.notes ?? null,
          nonRefundableDepositCents:
            dto.nonRefundableDepositCents ?? this.depositFromRules(property),
          submittedAt: new Date(),
        }),
      );
    });

    this.logger.log(
      `Listing cancellation policy v${saved.version} submitted for ${propertyId} by ${userId}`,
    );
    return this.toResponse(saved);
  }

  async updateListingPending(
    propertyId: string,
    userId: string,
    dto: SubmitCancellationPolicyDto,
  ) {
    await this.requireManageableProperty(propertyId, userId);
    const pending = await this.policyRepo.findOne({
      where: {
        propertyId,
        scope: CancellationPolicyScope.listing,
        status: CancellationPolicyStatus.pending,
      },
    });
    if (!pending) {
      throw new NotFoundException(
        'No cancellation policy is awaiting review for this listing',
      );
    }
    return this.toResponse(await this.applyEdit(pending, dto));
  }

  async withdrawListingPending(propertyId: string, userId: string) {
    await this.requireManageableProperty(propertyId, userId);
    const pending = await this.policyRepo.findOne({
      where: {
        propertyId,
        scope: CancellationPolicyScope.listing,
        status: CancellationPolicyStatus.pending,
      },
    });
    if (!pending) {
      throw new NotFoundException(
        'No cancellation policy is awaiting review for this listing',
      );
    }
    await this.policyRepo.delete({ id: pending.id });

    // Withdrawing was the block. If the listing was parked waiting on this
    // review it can go live now — the host already asked for that by pressing
    // Publish, and should not have to ask twice.
    await this.propertiesService.releaseParkedListing(propertyId);

    return { success: true };
  }

  /**
   * Overrides this listing with a RideJoy preset.
   *
   * Note the supersede predicate: `{ propertyId, scope: 'listing' }`, never
   * `{ id: property.cancellationPolicyId }`. That pointer may be a shared
   * host-scope row, and retiring it here would change the terms on every other
   * listing frozen on it.
   */
  async setListingPreset(
    propertyId: string,
    userId: string,
    preset: CancellationPreset,
  ) {
    await this.requireManageableProperty(propertyId, userId);

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CancellationPolicy,
        {
          propertyId,
          scope: CancellationPolicyScope.listing,
          status: CancellationPolicyStatus.approved,
        },
        { status: CancellationPolicyStatus.superseded },
      );
      await manager.update(
        Property,
        { id: propertyId },
        {
          cancellationPolicyId: null,
          cancellationPreset: preset,
          cancellationPolicySource: 'override',
        },
      );
    });

    // A preset needs no review, so choosing one clears any block. Publish a
    // listing that was parked waiting on a ladder the host has now abandoned.
    await this.propertiesService.releaseParkedListing(propertyId);

    return this.getForListing(propertyId, userId);
  }

  /**
   * Clears the override so the listing follows the account default again,
   * re-freezing it at whatever that default is right now.
   *
   * Same predicate discipline as `setListingPreset` — the listing's own
   * approved row is retired by scope, never by the pointer.
   */
  async clearListingOverride(propertyId: string, userId: string) {
    const property = await this.requireManageableProperty(propertyId, userId);
    if (property.cancellationPolicySource !== 'override') {
      throw new ConflictException(
        'This listing is already following your account cancellation policy',
      );
    }

    const owner = await this.userRepo.findOne({
      where: { id: property.ownerId },
    });
    const hostPolicy = owner?.defaultCancellationPolicyId
      ? await this.policyRepo.findOne({
          where: {
            id: owner.defaultCancellationPolicyId,
            status: CancellationPolicyStatus.approved,
          },
        })
      : null;

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CancellationPolicy,
        {
          propertyId,
          scope: CancellationPolicyScope.listing,
          status: CancellationPolicyStatus.approved,
        },
        { status: CancellationPolicyStatus.superseded },
      );
      await manager.update(
        Property,
        { id: propertyId },
        {
          cancellationPolicyId: hostPolicy?.id ?? null,
          cancellationPreset: hostPolicy
            ? null
            : (owner?.defaultCancellationPreset ?? 'flexible'),
          cancellationPolicySource: 'inherited',
        },
      );
    });

    // Back on the account default, which is already approved — so nothing is
    // blocking a parked listing any more.
    await this.propertiesService.releaseParkedListing(propertyId);

    return this.getForListing(propertyId, userId);
  }

  // ─── HELPERS ────────────────────────────────────────────────────────────────

  /** Per-scope version counter. Assigned inside the submit transaction. */
  private async nextVersion(
    repo: Repository<CancellationPolicy>,
    where: Partial<Pick<CancellationPolicy, 'hostId' | 'propertyId' | 'scope'>>,
  ): Promise<number> {
    const qb = repo
      .createQueryBuilder('p')
      .select('COALESCE(MAX(p.version), 0)', 'max')
      .where('p.scope = :scope', { scope: where.scope });
    if (where.propertyId) {
      qb.andWhere('p.property_id = :propertyId', {
        propertyId: where.propertyId,
      });
    } else {
      qb.andWhere('p.host_id = :hostId', { hostId: where.hostId });
    }
    const row = await qb.getRawOne<{ max: string }>();
    return Number(row?.max ?? 0) + 1;
  }

  private async applyEdit(
    pending: CancellationPolicy,
    dto: SubmitCancellationPolicyDto,
  ): Promise<CancellationPolicy> {
    pending.tiers = normalizeTiers(dto.tiers);
    pending.notes = dto.notes ?? null;
    if (dto.nonRefundableDepositCents !== undefined) {
      pending.nonRefundableDepositCents = dto.nonRefundableDepositCents;
    }
    // Back of the review queue: an edited submission is a new proposal.
    pending.submittedAt = new Date();
    return this.policyRepo.save(pending);
  }

  /** How many of a host's listings follow the account default versus override it. */
  private async listingCounts(hostId: string) {
    const [total, overridden] = await Promise.all([
      this.propertyRepo.count({ where: { ownerId: hostId } }),
      this.propertyRepo.count({
        where: { ownerId: hostId, cancellationPolicySource: 'override' },
      }),
    ]);
    return { total, inheriting: total - overridden, overridden };
  }

  /**
   * Seeds a listing policy's deposit from the wizard's existing value, which
   * lives in `rules` in DOLLARS while this column is cents.
   *
   * Delegates to the refund engine's own reader rather than repeating it. The
   * two copies were identical until one had to start tolerating the amount
   * being stored in the toggle key, at which point a seeded policy would have
   * silently disagreed with the refund that policy governs.
   */
  private depositFromRules(property: Property): number {
    return depositCentsFromRules(
      (property.rules as Record<string, unknown>) ?? {},
    );
  }

  private toResponse(policy: CancellationPolicy) {
    return {
      id: policy.id,
      scope: policy.scope,
      version: policy.version,
      status: policy.status,
      tiers: policy.tiers,
      notes: policy.notes,
      nonRefundableDepositCents: policy.nonRefundableDepositCents,
      submittedAt: policy.submittedAt?.toISOString() ?? null,
      reviewedAt: policy.reviewedAt?.toISOString() ?? null,
      rejectionReason: policy.rejectionReason,
    };
  }
}
