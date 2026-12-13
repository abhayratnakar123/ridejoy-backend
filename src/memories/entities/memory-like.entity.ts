import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/**
 * One row per (memory, user) like. The unique pair is the whole design: a
 * double-tap, a retry, or two taps racing from two devices all collapse to a
 * single row, which is what keeps `stay_memories.like_count` honest.
 *
 * The counter on `stay_memories` is a denormalization of this table. It is
 * maintained with an atomic `like_count = like_count + 1` inside the same
 * transaction as the insert — never read-modify-write, which loses updates
 * under concurrency.
 */
@Entity('memory_likes')
@Unique('UQ_memory_likes_memory_user', ['memoryId', 'userId'])
@Index(['userId', 'createdAt'])
export class MemoryLike {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'memory_id' })
  memoryId!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
