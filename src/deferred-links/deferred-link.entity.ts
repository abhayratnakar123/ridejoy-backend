import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * A share link someone opened on their phone without the app installed. When
 * the app first launches on that phone, it claims the link and opens the same
 * listing or farm, so a new rider lands where the link pointed instead of on
 * the home screen. Rows live for a day at most.
 */
@Entity('deferred_links')
@Index('IDX_deferred_links_lookup', ['ipHash', 'platform', 'createdAt'])
export class DeferredLink {
  @PrimaryGeneratedColumn('uuid') id!: string;

  /** HMAC of the visitor's IP address. The address itself is never stored. */
  @Column({ name: 'ip_hash', type: 'varchar', length: 64 })
  ipHash!: string;

  @Column({ type: 'varchar', length: 10 })
  platform!: 'ios' | 'android';

  /** `listing/{uuid}` or `farm/{uuid}`. */
  @Column({ type: 'varchar', length: 80 })
  path!: string;

  @Column({ name: 'claimed_at', type: 'timestamptz', nullable: true })
  claimedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
