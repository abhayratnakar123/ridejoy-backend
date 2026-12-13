import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity';
import { ReferralPartner } from '../../referrals/entities/referral-partner.entity';

/**
 * A single referral edge: some referrer brought `referredUser` onto the app.
 *
 * The referrer is polymorphic — either an app user (`referrerUserId`) or an
 * imported ambassador (`referrerPartnerId`). Exactly one of the two is set,
 * enforced by a DB check constraint. Each user can be referred at most once
 * (`referred_user_id` is unique), so the table is a forest of who-brought-whom.
 */
@Entity('referrals')
@Index(['referrerUserId'])
@Index(['referrerPartnerId'])
export class Referral {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'referrer_user_id', nullable: true })
  referrerUserId!: string | null;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'referrer_user_id' })
  referrerUser?: User | null;

  @Column({ type: 'uuid', name: 'referrer_partner_id', nullable: true })
  referrerPartnerId!: string | null;

  @ManyToOne(() => ReferralPartner, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'referrer_partner_id' })
  referrerPartner?: ReferralPartner | null;

  @Column({ type: 'uuid', name: 'referred_user_id', unique: true })
  referredUserId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'referred_user_id' })
  referredUser!: User;

  @Column({ type: 'varchar', length: 16, name: 'code_used' })
  codeUsed!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
