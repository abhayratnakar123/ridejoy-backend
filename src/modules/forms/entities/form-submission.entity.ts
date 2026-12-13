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
import { Form } from './form.entity';
import { BusinessHost } from '../../business-host/entities/business-host.entity';

export const SubmissionStatus = {
  draft: 'draft',
  completed: 'completed',
} as const;
export type SubmissionStatus =
  (typeof SubmissionStatus)[keyof typeof SubmissionStatus];

@Entity('form_submissions')
@Unique(['userId', 'formId'])
@Index(['userId'])
@Index(['businessId'])
export class FormSubmission {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'form_id' })
  formId!: string;

  @Column({ type: 'uuid', name: 'business_id', nullable: true })
  businessId!: string | null;

  @Column({
    type: 'enum',
    enum: ['draft', 'completed'],
    enumName: 'submission_status_enum',
    default: 'draft',
  })
  status!: SubmissionStatus;

  @Column({ type: 'integer', default: 1, name: 'current_step' })
  currentStep!: number;

  @Column({ type: 'jsonb' })
  answers!: unknown;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => Form, (f) => f.submissions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'form_id' })
  form!: Form;

  @ManyToOne(() => BusinessHost, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'business_id' })
  business!: BusinessHost | null;
}
