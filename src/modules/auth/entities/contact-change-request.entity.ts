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
import { Exclude } from 'class-transformer';
import { User } from '../../../users/entities/user.entity';

export const ContactChangeType = {
  email: 'email',
  phone: 'phone',
} as const;
export type ContactChangeType =
  (typeof ContactChangeType)[keyof typeof ContactChangeType];

export const ContactChangeStage = {
  /** Waiting on the code sent to the contact already on the account. */
  pending_current: 'pending_current',
  /** Old contact proved; waiting on the code sent to the new one. */
  pending_new: 'pending_new',
  completed: 'completed',
  cancelled: 'cancelled',
} as const;
export type ContactChangeStage =
  (typeof ContactChangeStage)[keyof typeof ContactChangeStage];

/**
 * One in-progress "change my verified email / phone" flow.
 *
 * The code lives on this row rather than in `otp_codes` on purpose: this flow
 * sends two codes to two different destinations and only the *second* one may
 * commit the change, so a code has to be bound to a specific request at a
 * specific stage. `otp_codes` is keyed by (user, purpose, phone|email) with no
 * room for that, and widening it would change the semantics of every existing
 * OTP path. Same hashing and attempt-cap rules as `otp_codes`, though.
 */
@Entity('contact_change_requests')
@Index(['userId', 'type', 'stage'])
export class ContactChangeRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({
    type: 'enum',
    enum: ['email', 'phone'],
    enumName: 'contact_change_type_enum',
  })
  type!: ContactChangeType;

  @Column({
    type: 'enum',
    enum: ['pending_current', 'pending_new', 'completed', 'cancelled'],
    enumName: 'contact_change_stage_enum',
    default: 'pending_current',
  })
  stage!: ContactChangeStage;

  /** What the user wants to change to. Normalised (email lowercased). */
  @Column({ type: 'varchar', name: 'new_value' })
  newValue!: string;

  /**
   * Snapshot of the contact the first code went to. Re-checked before the
   * commit: if the account's email/phone changed by some other route while
   * this request was open, the proof no longer applies to the current contact.
   */
  @Column({ type: 'varchar', name: 'current_value' })
  currentValue!: string;

  /** SHA-256 of the code for the *current* stage. */
  @Column({ type: 'varchar', name: 'code_hash' })
  @Exclude()
  codeHash!: string;

  @Column({ type: 'timestamp', name: 'code_expires_at' })
  codeExpiresAt!: Date;

  /** Wrong-code attempts against the current stage; reset when a stage starts. */
  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  /** Codes re-sent for this request, across both stages. Capped. */
  @Column({ type: 'integer', default: 0, name: 'resend_count' })
  resendCount!: number;

  @Column({ type: 'timestamp', nullable: true, name: 'current_verified_at' })
  currentVerifiedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'completed_at' })
  completedAt!: Date | null;

  /** Whole-flow deadline, independent of the per-stage code expiry. */
  @Column({ type: 'timestamp', name: 'expires_at' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;
}
