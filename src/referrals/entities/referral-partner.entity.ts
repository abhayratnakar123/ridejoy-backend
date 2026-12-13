import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * An external referrer imported by an admin (an "ambassador") who is not — or
 * not yet — an app user. Holds just enough to attribute signups to them and to
 * let the admin share their code. If the same email later matches an app user,
 * attribution lives on that user instead (imports match users first).
 *
 * `referral_code` must be unique across BOTH this table and `users` — a signup
 * enters a single code that resolves to exactly one referrer. That cross-table
 * uniqueness is enforced in ReferralCodeService, not by a DB constraint.
 */
@Entity('referral_partners')
export class ReferralPartner {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 255 })
  email!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 16, name: 'referral_code' })
  referralCode!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
