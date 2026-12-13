import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

/**
 * One row in a user's in-app notification inbox.
 *
 * Written from `PushService.sendToUser`, so the inbox and the phone's push
 * tray can never disagree: whatever was pushed is what is listed. `type`,
 * `role` and the ids are the same routing payload the push carries, which is
 * what lets the app open the right screen when a row is tapped.
 */
@Entity('notifications')
@Index('IDX_notifications_user_created', ['userId', 'createdAt'])
@Index('IDX_notifications_user_unread', ['userId'], {
  where: '"read_at" IS NULL',
})
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** The recipient. */
  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  /**
   * Which shell the app opens this in — 'host' or 'traveler'. Null for
   * role-less notices (a support-ticket update), which show in both inboxes.
   * Kept as text, not an enum: most users hold both roles.
   */
  @Column({ type: 'varchar', length: 16, nullable: true })
  role!: string | null;

  /** Routing vocabulary from `push-types.ts`, e.g. `host_booking_request`. */
  @Column({ type: 'varchar', length: 64 })
  type!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text' })
  body!: string;

  @Column({ type: 'uuid', name: 'booking_id', nullable: true })
  bookingId!: string | null;

  @Column({ type: 'uuid', name: 'conversation_id', nullable: true })
  conversationId!: string | null;

  /** Canonical web/deep link, straight from the push payload. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  link!: string | null;

  /** The full routing payload, for ids that have no column (e.g. ticketNumber). */
  @Column({ type: 'jsonb', nullable: true })
  data!: Record<string, string> | null;

  /** Booking events are important; chat traffic and support notices are not. */
  @Column({ type: 'boolean', name: 'is_important', default: false })
  isImportant!: boolean;

  @Column({ type: 'timestamp', name: 'read_at', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
