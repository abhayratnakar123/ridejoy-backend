import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const ConversationStatus = {
  active: 'active',
  archived: 'archived',
  blocked: 'blocked',
} as const;
export type ConversationStatus =
  (typeof ConversationStatus)[keyof typeof ConversationStatus];

/**
 * A traveler ↔ host thread — exactly one per pair.
 *
 * The two parties are fixed columns rather than a participants table: RideJoy
 * threads are always 1:1 (traveler ↔ host), so this removes a join from every
 * inbox read. Co-hosts can *send* into a thread on the host's behalf — they are
 * resolved through `co_hosts` at request time, not stored here — which is why
 * `Message.senderId` may hold a user id that appears in neither column.
 *
 * Unread state is therefore tracked per *side* (traveler / host), not per user.
 */
/*
 * Uniqueness is `uq_conversations_traveler_host` on (traveler_id, host_id),
 * created in 1784900000000-OneConversationPerHost. It replaced two partial
 * indexes that also keyed on property_id, which gave a business host one chat
 * per listing with the same guest. The migration is the source of truth for the
 * index; do not add @Unique here as well.
 */
@Entity('conversations')
@Index(['travelerId', 'lastMessageAt'])
@Index(['hostId', 'lastMessageAt'])
@Index(['bookingId'])
export class Conversation {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ type: 'uuid', name: 'traveler_id' })
  travelerId!: string;

  /** Property owner (`properties.owner_id`) — never a co-host. */
  @Column({ type: 'uuid', name: 'host_id' })
  hostId!: string;

  /**
   * The listing the thread is *currently* about — context for the header and
   * for deep links, not part of the thread's identity. Moves forward as the
   * traveler asks about another listing, and is never cleared back to null.
   */
  @Column({ type: 'uuid', name: 'property_id', nullable: true })
  propertyId!: string | null;

  /**
   * The stay the thread is currently about, for deep-linking. Re-stamped when a
   * newer booking is discussed, on the same 'context, not identity' footing as
   * propertyId.
   */
  @Column({ type: 'uuid', name: 'booking_id', nullable: true })
  bookingId!: string | null;

  @Column({
    type: 'enum',
    enum: ['active', 'archived', 'blocked'],
    enumName: 'conversations_status_enum',
    default: 'active',
  })
  status!: ConversationStatus;

  /** Set when status = blocked, so we know who to keep out. */
  @Column({ type: 'uuid', name: 'blocked_by_user_id', nullable: true })
  blockedByUserId!: string | null;

  // ── Denormalized inbox columns (keep the list screen join-free) ────────────

  @Column({ type: 'timestamp', name: 'last_message_at', nullable: true })
  lastMessageAt!: Date | null;

  @Column({
    type: 'varchar',
    length: 160,
    name: 'last_message_preview',
    nullable: true,
  })
  lastMessagePreview!: string | null;

  @Column({ type: 'uuid', name: 'last_sender_id', nullable: true })
  lastSenderId!: string | null;

  @Column({ type: 'integer', default: 0, name: 'traveler_unread_count' })
  travelerUnreadCount!: number;

  @Column({ type: 'integer', default: 0, name: 'host_unread_count' })
  hostUnreadCount!: number;

  @Column({ type: 'timestamp', name: 'traveler_last_read_at', nullable: true })
  travelerLastReadAt!: Date | null;

  @Column({ type: 'timestamp', name: 'host_last_read_at', nullable: true })
  hostLastReadAt!: Date | null;

  @Column({ type: 'boolean', default: false, name: 'traveler_archived' })
  travelerArchived!: boolean;

  @Column({ type: 'boolean', default: false, name: 'host_archived' })
  hostArchived!: boolean;

  @Column({ type: 'boolean', default: false, name: 'traveler_muted' })
  travelerMuted!: boolean;

  @Column({ type: 'boolean', default: false, name: 'host_muted' })
  hostMuted!: boolean;

  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
