import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export const MessageType = {
  text: 'text',
  image: 'image',
  /** A document (pdf, doc, sheet…) the app renders as a download bubble. */
  file: 'file',
  /** Emitted by the platform (booking confirmed, cancelled…), no human sender. */
  system: 'system',
} as const;
export type MessageType = (typeof MessageType)[keyof typeof MessageType];

/**
 * What a sender may declare its attachment to be. Narrower than `MessageType`:
 * a client never declares `text` or `system` — those are ours to set.
 */
export const MessageAttachmentType = {
  image: 'image',
  file: 'file',
} as const;
export type MessageAttachmentType =
  (typeof MessageAttachmentType)[keyof typeof MessageAttachmentType];

/** Which side of the thread a message came from. */
export const MessageSenderSide = {
  traveler: 'traveler',
  host: 'host',
  system: 'system',
} as const;
export type MessageSenderSide =
  (typeof MessageSenderSide)[keyof typeof MessageSenderSide];

/*
 * `client_message_id` uniqueness is a partial unique index (WHERE
 * client_message_id IS NOT NULL) created in 1783600000000-CreateMessaging, so
 * system messages — which carry no client id — do not collide. See that file.
 */
@Entity('messages')
@Index(['conversationId', 'createdAt'])
export class Message {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ type: 'uuid', name: 'conversation_id' })
  conversationId!: string;

  /** Null only for `system` messages. May be a co-host on the host side. */
  @Column({ type: 'uuid', name: 'sender_id', nullable: true })
  senderId!: string | null;

  @Column({
    type: 'enum',
    enum: ['traveler', 'host', 'system'],
    enumName: 'messages_sender_side_enum',
    name: 'sender_side',
  })
  senderSide!: MessageSenderSide;

  @Column({
    type: 'enum',
    enum: ['text', 'image', 'file', 'system'],
    enumName: 'messages_type_enum',
    default: 'text',
  })
  type!: MessageType;

  @Column({ type: 'text', nullable: true })
  body!: string | null;

  /** Cloudinary URL for `image` and `file` messages. */
  @Column({
    type: 'varchar',
    length: 1000,
    name: 'attachment_url',
    nullable: true,
  })
  attachmentUrl!: string | null;

  /**
   * Original name of an attached document — the label the bubble shows, since a
   * Cloudinary URL is unreadable. Always set for `file`, optional for `image`.
   */
  @Column({ type: 'varchar', length: 255, name: 'file_name', nullable: true })
  fileName!: string | null;

  /**
   * Bytes, as declared by the sender — display only, so the app can show "2.4
   * MB" without fetching. Not a limit; see MAX_ATTACHMENT_SIZE_BYTES.
   */
  @Column({ type: 'integer', name: 'file_size', nullable: true })
  fileSize!: number | null;

  /** Whitelisted mime type. Decides which bubble the app renders. */
  @Column({ type: 'varchar', length: 120, name: 'mime_type', nullable: true })
  mimeType!: string | null;

  /**
   * Client-generated idempotency key. Mobile retries on flaky connections, and
   * the socket transport can redeliver — without this the same message lands
   * twice. Unique per conversation; nullable for system messages.
   */
  @Column({
    type: 'varchar',
    length: 64,
    name: 'client_message_id',
    nullable: true,
  })
  clientMessageId!: string | null;

  /** Soft delete — keeps the thread coherent for the other party. */
  @Column({ type: 'timestamp', name: 'deleted_at', nullable: true })
  deletedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
}
