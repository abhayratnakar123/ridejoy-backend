import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { FormStep } from './form-step.entity';

@Entity('form_fields')
@Index(['stepId'])
export class FormField {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'step_id' })
  stepId!: string;

  @Column({ type: 'varchar', name: 'field_key' })
  fieldKey!: string;

  @Column({ type: 'varchar' })
  type!: string;

  @Column({ type: 'varchar' })
  label!: string;

  @Column({ type: 'varchar', nullable: true })
  placeholder!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'help_text' })
  helpText!: string | null;

  @Column({ type: 'boolean', default: false })
  required!: boolean;

  @Column({ type: 'integer', name: 'field_order' })
  fieldOrder!: number;

  @Column({ type: 'jsonb', nullable: true })
  options!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  validations!: unknown | null;

  @Column({ type: 'jsonb', nullable: true, name: 'visible_if' })
  visibleIf!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: unknown | null;

  @ManyToOne(() => FormStep, (s) => s.fields, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'step_id' })
  @Exclude()
  step!: FormStep;
}
