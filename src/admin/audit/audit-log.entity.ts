import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('admin_audit_log')
@Index(['adminUserId', 'createdAt'])
@Index(['targetType', 'targetId'])
@Index(['action', 'createdAt'])
export class AdminAuditLog {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'admin_user_id' }) adminUserId!: string;
  @Column({ type: 'varchar', length: 64 }) action!: string;
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'target_type' })
  targetType!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'target_id' })
  targetId!: string | null;
  @Column({ type: 'jsonb', nullable: true }) payload!: unknown | null;
  @Column({ type: 'text', nullable: true }) reason!: string | null;
  @Column({ type: 'inet', nullable: true, name: 'ip_address' }) ipAddress!:
    | string
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
}
