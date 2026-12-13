import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  JoinColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';

export const DevicePlatform = {
  android: 'android',
  ios: 'ios',
  web: 'web',
} as const;
export type DevicePlatform =
  (typeof DevicePlatform)[keyof typeof DevicePlatform];

/**
 * One FCM registration token per device per user. A single user may have
 * several active tokens (phone + tablet, reinstalls, etc.). Tokens are pruned
 * automatically when FCM reports them as unregistered.
 */
@Entity('device_tokens')
@Index(['userId'])
// One row per physical device per user. FCM rotates tokens, so `token` alone
// cannot identify a device — without this the same phone accumulates a new row
// on every rotation and old, dead tokens keep getting pushed to. Legacy rows
// have a NULL device_id, and Postgres treats NULLs as distinct, so they coexist.
@Index(['userId', 'deviceId'], { unique: true })
export class DeviceToken {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  /** FCM registration token handed to the app by the Firebase SDK. */
  @Column({ type: 'varchar', length: 512, unique: true })
  token!: string;

  @Column({
    type: 'enum',
    enum: ['android', 'ios', 'web'],
    enumName: 'device_platform_enum',
  })
  platform!: DevicePlatform;

  /**
   * Stable device id supplied by the app (survives token rotation and reinstall
   * within the same install id). Nullable for rows created before the app began
   * sending it.
   */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'device_id' })
  deviceId!: string | null;

  @Column({ type: 'timestamp', nullable: true, name: 'last_used_at' })
  lastUsedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
