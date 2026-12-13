import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export const AccountDeletedBy = {
  self: 'self',
  admin: 'admin',
} as const;
export type AccountDeletedBy =
  (typeof AccountDeletedBy)[keyof typeof AccountDeletedBy];

/**
 * Immutable audit record of a deleted account.
 *
 * Account deletion is a hard delete — the `users` row and its related data are
 * gone — so this table snapshots who the user was at the moment they left.
 * There is deliberately NO foreign key to `users`: the log must outlive the
 * user it describes, so nothing cascades it away. Secrets (password hash,
 * Stripe ids) are never copied here.
 */
@Entity('account_deletion_logs')
@Index(['userId'])
@Index(['email'])
@Index(['createdAt'])
export class AccountDeletionLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** The deleted user's original id. Plain uuid, no FK (the user is gone). */
  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'varchar', nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'first_name' })
  firstName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'last_name' })
  lastName!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'host_type' })
  hostType!: string | null;

  /** Role names the user held at deletion time, e.g. ['host', 'traveler']. */
  @Column({ type: 'jsonb', nullable: true })
  roles!: string[] | null;

  /** When the deleted account was originally created. */
  @Column({ type: 'timestamp', nullable: true, name: 'account_created_at' })
  accountCreatedAt!: Date | null;

  /** Who triggered the deletion — the user themselves or an admin. */
  @Column({
    type: 'enum',
    enum: ['self', 'admin'],
    enumName: 'account_deleted_by_enum',
    default: 'self',
    name: 'deleted_by',
  })
  deletedBy!: AccountDeletedBy;

  /** Set when deletedBy = admin: the admin who performed it. */
  @Column({ type: 'uuid', nullable: true, name: 'deleted_by_admin_id' })
  deletedByAdminId!: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  reason!: string | null;

  /** Sanitized snapshot of the remaining scalar user fields (no secrets). */
  @Column({ type: 'jsonb', nullable: true })
  snapshot!: Record<string, unknown> | null;

  /** When the deletion happened (this row was written). */
  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
