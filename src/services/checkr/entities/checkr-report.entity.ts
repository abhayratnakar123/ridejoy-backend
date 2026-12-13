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
import { User } from '../../../users/entities/user.entity';

export const CheckrReportStatus = {
  pending: 'pending',
  processing: 'processing',
  completed: 'completed',
  failed: 'failed',
  suspended: 'suspended',
} as const;
export type CheckrReportStatus =
  (typeof CheckrReportStatus)[keyof typeof CheckrReportStatus];

@Entity('checkr_reports')
@Index(['userId'])
@Index(['checkrReportId'])
export class CheckrReport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'varchar', nullable: true, name: 'checkr_candidate_id' })
  checkrCandidateId!: string | null;

  @Column({
    type: 'varchar',
    nullable: true,
    unique: true,
    name: 'checkr_report_id',
  })
  checkrReportId!: string | null;

  @Column({
    type: 'enum',
    enum: ['pending', 'processing', 'completed', 'failed', 'suspended'],
    enumName: 'checkr_report_status_enum',
    default: 'pending',
  })
  status!: CheckrReportStatus;

  @Column({ type: 'varchar', nullable: true })
  result!: string | null;

  @CreateDateColumn({ name: 'initiated_at' })
  initiatedAt!: Date;

  @Column({ type: 'timestamp', nullable: true, name: 'completed_at' })
  completedAt!: Date | null;

  @Column({ type: 'jsonb', nullable: true, name: 'raw_payload' })
  rawPayload!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
