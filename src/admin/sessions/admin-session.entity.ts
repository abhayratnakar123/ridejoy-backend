import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('admin_sessions')
@Index(['adminUserId', 'startedAt'])
export class AdminSession {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'admin_user_id' }) adminUserId!: string;
  @Column({ type: 'inet', nullable: true, name: 'ip_address' }) ipAddress!:
    | string
    | null;
  @Column({ type: 'text', nullable: true, name: 'user_agent' }) userAgent!:
    | string
    | null;
  @CreateDateColumn({ name: 'started_at' }) startedAt!: Date;
  @Column({ type: 'timestamp', nullable: true, name: 'ended_at' })
  endedAt!: Date | null;
}
