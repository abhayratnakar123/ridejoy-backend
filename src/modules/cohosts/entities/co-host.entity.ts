import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';
import { BusinessHost } from '../../business-host/entities/business-host.entity';

export const CoHostStatus = {
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;
export type CoHostStatus = (typeof CoHostStatus)[keyof typeof CoHostStatus];

@Entity('co_hosts')
@Index(['businessId'])
@Index(['primaryHostId'])
@Index(['coHostUserId'])
@Index(['token'])
export class CoHost {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'business_id' })
  businessId!: string;

  @Column({ type: 'uuid', name: 'primary_host_id' })
  primaryHostId!: string;

  @Column({ type: 'uuid', nullable: true, name: 'co_host_user_id' })
  coHostUserId!: string | null;

  @Column({ type: 'varchar', name: 'invite_email' })
  inviteEmail!: string;

  @Column({ type: 'varchar', nullable: true, name: 'role_label' })
  roleLabel!: string | null;

  @Column({ type: 'varchar', unique: true })
  token!: string;

  @Column({
    type: 'enum',
    enum: ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'],
    enumName: 'co_host_status_enum',
    default: 'PENDING',
  })
  status!: CoHostStatus;

  @CreateDateColumn({ name: 'invited_at' })
  invitedAt!: Date;

  @Column({ type: 'timestamp', nullable: true, name: 'accepted_at' })
  acceptedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'revoked_at' })
  revokedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => BusinessHost, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'business_id' })
  business!: BusinessHost;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'primary_host_id' })
  primaryHost!: User;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'co_host_user_id' })
  coHostUser!: User | null;
}
