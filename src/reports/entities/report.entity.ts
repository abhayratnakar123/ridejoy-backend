import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** The last five describe reel/video content; the first four predate it and
 *  describe conduct in chat, bookings and stays. */
export const REPORT_CATEGORIES = [
  'harassment',
  'scam',
  'property_damage',
  'safety',
  'sexual_content',
  'violence',
  'hate_speech',
  'spam',
  'copyright',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export type ReportStatus = 'open' | 'in_review' | 'resolved' | 'dismissed';

export const REPORT_RESOLUTIONS = [
  'refunded',
  'warned',
  'suspended',
  /** The reported reel was taken down. */
  'content_removed',
  'no_action',
  'other',
] as const;
export type ReportResolution = (typeof REPORT_RESOLUTIONS)[number];

@Entity('reports')
@Index(['status', 'createdAt'])
@Index(['reporterId'])
@Index(['reportedUserId'])
export class Report {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'reporter_id' }) reporterId!: string;
  @Column({ type: 'uuid', name: 'reported_user_id' }) reportedUserId!: string;
  @Column({ type: 'uuid', nullable: true, name: 'booking_id' }) bookingId!:
    | string
    | null;
  /**
   * The chat message that triggered the report, when there is one. Null for
   * user- or booking-level reports, and reset to null if the message is ever
   * hard-deleted (FK is ON DELETE SET NULL) — the report survives either way.
   */
  @Column({ type: 'uuid', nullable: true, name: 'message_id' }) messageId!:
    | string
    | null;
  /** Denormalized off the message so the thread window outlives its deletion. */
  @Column({ type: 'uuid', nullable: true, name: 'conversation_id' })
  conversationId!: string | null;
  /**
   * The reel (stay memory) this report is about, when there is one. Same
   * ON DELETE SET NULL contract as `message_id`: deleting the video must not
   * delete the complaint about it, or an author could clear the moderation
   * queue by removing the evidence.
   */
  @Column({ type: 'uuid', nullable: true, name: 'memory_id' }) memoryId!:
    | string
    | null;
  @Column({
    type: 'enum',
    enum: REPORT_CATEGORIES,
    enumName: 'reports_category_enum',
  })
  category!: ReportCategory;
  @Column({ type: 'text' }) body!: string;
  @Column({ type: 'jsonb', nullable: true }) screenshots!: unknown | null;
  @Column({
    type: 'enum',
    enum: ['open', 'in_review', 'resolved', 'dismissed'],
    enumName: 'reports_status_enum',
    default: 'open',
  })
  status!: ReportStatus;
  @Column({
    type: 'enum',
    enum: REPORT_RESOLUTIONS,
    enumName: 'reports_resolution_enum',
    nullable: true,
  })
  resolution!: ReportResolution | null;
  @Column({ type: 'text', nullable: true, name: 'admin_notes' }) adminNotes!:
    | string
    | null;
  @Column({ type: 'timestamp', nullable: true, name: 'resolved_at' })
  resolvedAt!: Date | null;
  @Column({ type: 'uuid', nullable: true, name: 'resolved_by_admin_id' })
  resolvedByAdminId!: string | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
