import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/**
 * One row per (memory, user) save — the bookmark behind the "Saved" tab.
 *
 * Deliberately a separate table from `memory_likes` rather than a flag on it.
 * A like is a public signal that feeds `stay_memories.like_count`; a save is a
 * private bookmark nobody else sees. Collapsing them would mean un-liking a
 * reel silently drops it out of the user's saved list, and would leak the
 * bookmark into a counter that is rendered to everyone.
 *
 * No counter is denormalized off this table: nothing displays a save count, so
 * there is nothing to keep in sync.
 */
@Entity('memory_saves')
@Unique('UQ_memory_saves_memory_user', ['memoryId', 'userId'])
@Index(['userId', 'createdAt'])
export class MemorySave {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'memory_id' })
  memoryId!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
