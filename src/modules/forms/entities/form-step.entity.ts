import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { Form } from './form.entity';
import { FormField } from './form-field.entity';

@Entity('form_steps')
@Index(['formId'])
export class FormStep {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'form_id' })
  formId!: string;

  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'varchar', nullable: true })
  description!: string | null;

  @Column({ type: 'integer', name: 'step_order' })
  stepOrder!: number;

  @Column({ type: 'integer', nullable: true, name: 'progress_percent' })
  progressPercent!: number | null;

  @ManyToOne(() => Form, (f) => f.steps, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'form_id' })
  @Exclude()
  form!: Form;

  @OneToMany(() => FormField, (f) => f.step, { cascade: ['insert', 'update'] })
  fields!: FormField[];
}
