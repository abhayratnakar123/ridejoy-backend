import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { FormStep } from './form-step.entity';
import { FormSubmission } from './form-submission.entity';
import { HostType } from '../../../users/entities/user.entity';

export const FormStatus = {
  draft: 'draft',
  published: 'published',
  archived: 'archived',
} as const;
export type FormStatus = (typeof FormStatus)[keyof typeof FormStatus];

@Entity('forms')
@Unique(['formKey', 'version'])
@Index(['profileType', 'status'])
export class Form {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', name: 'form_key' })
  formKey!: string;

  @Column({
    type: 'enum',
    enum: ['individual', 'business', 'non_profit', 'traveler'],
    enumName: 'host_type_enum',
    name: 'profile_type',
  })
  profileType!: HostType;

  @Column({ type: 'integer' })
  version!: number;

  @Column({
    type: 'enum',
    enum: ['draft', 'published', 'archived'],
    enumName: 'form_status_enum',
    default: 'draft',
  })
  status!: FormStatus;

  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'varchar', nullable: true })
  description!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => FormStep, (s) => s.form, { cascade: ['insert', 'update'] })
  steps!: FormStep[];

  @OneToMany(() => FormSubmission, (s) => s.form)
  submissions!: FormSubmission[];
}
