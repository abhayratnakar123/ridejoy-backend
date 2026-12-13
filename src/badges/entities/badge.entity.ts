import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BadgeAudience, BadgeCriteria } from '../badge-criteria';

@Entity('badges')
export class Badge {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /**
   * Stable machine slug (e.g. `trail_seeker`). Frontends map this to the badge
   * artwork; seed/upsert keys off it so re-seeding is idempotent.
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64, nullable: true })
  code!: string | null;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 128 })
  name!: string;

  @Column({ type: 'varchar', length: 16, default: 'traveler' })
  audience!: BadgeAudience;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text', nullable: true, name: 'icon_url' })
  iconUrl!: string | null;

  /** Human-readable earning rule (from the client's badge doc). */
  @Column({ type: 'text', nullable: true, name: 'earn_criteria' })
  earnCriteria!: string | null;

  /** Machine-readable rule the evaluator runs. Null = admin-award only. */
  @Column({ type: 'jsonb', nullable: true })
  criteria!: BadgeCriteria | null;

  @Column({ type: 'smallint', default: 0, name: 'sort_order' })
  sortOrder!: number;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
