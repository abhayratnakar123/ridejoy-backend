import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('user_badges')
@Unique(['userId', 'badgeId'])
@Index(['userId'])
@Index(['badgeId'])
export class UserBadge {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'badge_id' })
  badgeId!: string;

  @Column({ type: 'timestamp', default: () => 'now()', name: 'awarded_at' })
  awardedAt!: Date;

  @Column({ type: 'uuid', nullable: true, name: 'awarded_by_admin_id' })
  awardedByAdminId!: string | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;
}
