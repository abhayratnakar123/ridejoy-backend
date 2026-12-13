import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Property } from '../../properties/entities/property.entity';
import { User } from '../../../users/entities/user.entity';

/**
 * Which level a policy sits at.
 *
 * `host` is the account-wide default a host sets from their profile; every
 * listing they create inherits it. `listing` is an override that applies to
 * one property only.
 */
export const CancellationPolicyScope = {
  host: 'host',
  listing: 'listing',
} as const;
export type CancellationPolicyScope =
  (typeof CancellationPolicyScope)[keyof typeof CancellationPolicyScope];

/**
 * Admin review state. A policy only governs bookings once it is `approved`.
 *
 * `superseded` is the retired-but-kept state: a policy stays approved and in
 * force until a newer version is approved, at which point the old row flips
 * here rather than being deleted. This is load-bearing, not bookkeeping — a
 * listing frozen at version N keeps pointing at N after the host approves
 * N+1, so a superseded row must stay resolvable forever.
 */
export const CancellationPolicyStatus = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
  superseded: 'superseded',
} as const;
export type CancellationPolicyStatus =
  (typeof CancellationPolicyStatus)[keyof typeof CancellationPolicyStatus];

/**
 * One version of a cancellation policy, at either level.
 *
 * Both levels share this table because they share every column, the review
 * workflow and the admin queue — the only difference is what the policy is
 * attached to.
 *
 * Rows are append-only: editing an approved policy inserts a new `pending`
 * row rather than mutating it, so the terms a traveler agreed to can always
 * be reconstructed and an edit cannot quietly skip review. Partial unique
 * indexes (see the migration) enforce at most one `pending` and one
 * `approved` row per host and per property.
 */
@Entity('cancellation_policies')
@Index(['hostId'])
@Index(['propertyId'])
@Index(['status', 'submittedAt'])
export class CancellationPolicy {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'enum',
    enum: ['host', 'listing'],
    enumName: 'cancellation_policy_scope_enum',
  })
  scope!: CancellationPolicyScope;

  /**
   * The owning user — set for BOTH scopes, so the admin queue and every
   * ownership check can join straight to `users` without going through
   * `properties`. For a listing-scoped row this is the property's `ownerId`.
   */
  @Column({ type: 'uuid', name: 'host_id' })
  hostId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'host_id' })
  host!: User;

  /** Set only when `scope` is `listing`; a DB check constraint enforces that. */
  @Column({ type: 'uuid', nullable: true, name: 'property_id' })
  propertyId!: string | null;

  @ManyToOne(() => Property, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'property_id' })
  property!: Property | null;

  /** 1-based, assigned as `max + 1` within this scope inside the submit transaction. */
  @Column({ type: 'int' })
  version!: number;

  @Column({
    type: 'enum',
    enum: ['pending', 'approved', 'rejected', 'superseded'],
    enumName: 'cancellation_policy_status_enum',
    default: 'pending',
  })
  status!: CancellationPolicyStatus;

  /**
   * The refund ladder, normalized to `daysBefore` DESC before it is persisted
   * so the engine can scan in order without re-sorting on every cancellation.
   */
  @Column({ type: 'jsonb' })
  tiers!: { daysBefore: number; refundPercent: number }[];

  /** Host's free-text caveats. Read by the admin during review; never parsed. */
  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  /**
   * Deposit withheld from any refund under this policy, in CENTS.
   *
   * Seeded at submit time from `properties.rules.nonRefundableDepositAmount`,
   * which is denominated in dollars. Whichever rung of the resolution chain
   * wins supplies the deposit, so the two units never mix — but that does make
   * this a second source of truth alongside the legacy `rules` value.
   */
  @Column({ type: 'int', default: 0, name: 'non_refundable_deposit_cents' })
  nonRefundableDepositCents!: number;

  @Column({ type: 'timestamp', name: 'submitted_at', default: () => 'now()' })
  submittedAt!: Date;

  @Column({ type: 'timestamp', nullable: true, name: 'reviewed_at' })
  reviewedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'reviewed_by_admin_id' })
  reviewedByAdminId!: string | null;

  @Column({ type: 'text', nullable: true, name: 'rejection_reason' })
  rejectionReason!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
