import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** A private trip photo a rider added to one stay in their travel journal. */
@Entity('journal_photos')
@Index(['userId', 'bookingId'])
export class JournalPhoto {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'booking_id' })
  bookingId!: string;

  @Column({ type: 'text' })
  url!: string;

  @Column({ type: 'text', nullable: true })
  caption!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
