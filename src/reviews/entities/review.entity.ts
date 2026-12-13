import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * `sealed`: written, but hidden from the other side and the public until both
 * the traveler and host have reviewed the stay, or 14 days after checkout.
 */
export type ReviewStatus =
  | 'pending'
  | 'sealed'
  | 'published'
  | 'flagged'
  | 'removed';

@Entity('reviews')
@Index(['status', 'createdAt'])
@Index(['authorId'])
@Index(['recipientId'])
@Index(['propertyId'])
export class Review {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'author_id' })
  authorId!: string;

  @Column({ type: 'uuid', name: 'recipient_id' })
  recipientId!: string;

  /**
   * The property being reviewed. Null for legacy user-to-user reviews;
   * set for traveler → listing reviews.
   */
  @Column({ type: 'uuid', nullable: true, name: 'property_id' })
  propertyId!: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'booking_id' })
  bookingId!: string | null;

  @Column({ type: 'smallint' })
  rating!: number;

  @Column({ type: 'text', nullable: true })
  text!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  photos!: unknown | null;

  /**
   * "Was this stay big-rig friendly?" from the guest: true / false, or null
   * when they weren't sure or weren't asked. Feeds the Big-rig friendly tag.
   */
  /** Guest book stickers (traveler) or the journal stamp (host), by id. */
  @Column({ type: 'jsonb', nullable: true })
  stickers!: string[] | null;

  @Column({ type: 'boolean', nullable: true, name: 'big_rig_friendly' })
  bigRigFriendly!: boolean | null;

  /** A woman guest: "Did you feel safe here as a woman?" Null when not asked or not sure. */
  @Column({ type: 'boolean', nullable: true, name: 'women_felt_safe' })
  womenFeltSafe!: boolean | null;

  /** An LGBTQ+ guest: "Did it feel open and affirming?" Null when not asked or not sure. */
  @Column({ type: 'boolean', nullable: true, name: 'lgbtq_affirming' })
  lgbtqAffirming!: boolean | null;

  @Column({
    type: 'enum',
    enum: ['pending', 'sealed', 'published', 'flagged', 'removed'],
    enumName: 'reviews_status_enum',
    default: 'pending',
  })
  status!: ReviewStatus;

  @Column({ type: 'jsonb', nullable: true, name: 'flag_reasons' })
  flagReasons!: unknown | null;

  @Column({ type: 'text', nullable: true, name: 'admin_notes' })
  adminNotes!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'published_at' })
  publishedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
