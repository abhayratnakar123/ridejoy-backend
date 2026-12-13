import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const MemoryStatus = {
  pending: 'pending',
  published: 'published',
  flagged: 'flagged',
  removed: 'removed',
} as const;
export type MemoryStatus = (typeof MemoryStatus)[keyof typeof MemoryStatus];

export interface MemoryMedia {
  url: string;
  type: 'photo' | 'video';
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

@Entity('stay_memories')
@Index(['propertyId'])
@Index(['authorId'])
@Index(['status', 'createdAt'])
export class StayMemory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'author_id' })
  authorId!: string;

  @Column({ type: 'uuid', name: 'property_id' })
  propertyId!: string;

  /**
   * The stay this memory is from. Memories are one-per-booking, enforced by the
   * partial unique index `UQ_stay_memories_author_booking` (see
   * 1783700000000-MemoriesPerBooking) — partial indexes cannot be expressed with
   * @Unique, so the migration is the source of truth.
   *
   * Still nullable at the column level: legacy rows predate the per-booking rule,
   * and it keeps the row if the booking is later removed. New writes always set it.
   */
  @Column({ type: 'uuid', nullable: true, name: 'booking_id' })
  bookingId!: string | null;

  @Column({ type: 'text', nullable: true })
  caption!: string | null;

  /** Ordered array of photo/video items uploaded by the traveler. */
  @Column({ type: 'jsonb' })
  media!: MemoryMedia[];

  /**
   * True when `media` contains at least one video — i.e. this memory is
   * eligible for the reels feed. Denormalized from `media` on write because a
   * jsonb containment test can't use a btree index, and the feed filters on it
   * for every page. Keep it in sync in `MemoriesService`, not by hand.
   */
  @Column({ type: 'boolean', name: 'has_video', default: false })
  hasVideo!: boolean;

  @Column({
    type: 'enum',
    enum: ['pending', 'published', 'flagged', 'removed'],
    enumName: 'stay_memories_status_enum',
    default: 'published',
  })
  status!: MemoryStatus;

  @Column({ type: 'integer', default: 0, name: 'like_count' })
  likeCount!: number;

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
