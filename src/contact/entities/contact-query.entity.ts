import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import {
  TICKET_STATUSES,
  type TicketCategory,
  type TicketPriority,
  type TicketStatus,
} from '../contact-ticket.constants';
import { ContactQueryEvent } from './contact-query-event.entity';

/**
 * A support ticket. The table keeps its original `contact_queries` name — the
 * app has always submitted to `POST /contact`. Everything that happens to a
 * ticket after it is opened lives in `contact_query_events`.
 */
@Entity('contact_queries')
@Index(['status', 'createdAt'])
@Index(['status', 'lastActivityAt'])
@Index(['userId'])
export class ContactQuery {
  @PrimaryGeneratedColumn('uuid') id!: string;

  /**
   * Human reference such as `RJ-001042`, assigned by a database sequence on
   * insert. Never written from code — reload the row after saving to read it.
   */
  @Column({
    type: 'varchar',
    length: 20,
    name: 'ticket_number',
    unique: true,
    insert: false,
    update: false,
  })
  ticketNumber!: string;

  /** The requester's account when they were signed in; null for anonymous tickets. */
  @Column({ type: 'uuid', nullable: true, name: 'user_id' })
  userId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user!: User | null;

  @Column({ type: 'varchar', length: 100, name: 'first_name' })
  firstName!: string;

  @Column({ type: 'varchar', length: 100, name: 'last_name' })
  lastName!: string;

  @Column({ type: 'varchar', length: 30, name: 'phone_number' })
  phoneNumber!: string;

  /** Account email at submission time — the form itself doesn't ask for one. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 255 })
  subject!: string;

  @Column({ type: 'text' })
  message!: string;

  @Column({ type: 'varchar', length: 30, default: 'general' })
  category!: TicketCategory;

  @Column({ type: 'varchar', length: 10, default: 'normal' })
  priority!: TicketPriority;

  @Column({
    type: 'enum',
    enum: [...TICKET_STATUSES],
    enumName: 'contact_ticket_status_enum',
    default: 'open',
  })
  status!: TicketStatus;

  @Column({ type: 'uuid', nullable: true, name: 'assigned_to_admin_id' })
  assignedToAdminId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_admin_id' })
  assignedAdmin!: User | null;

  /** First reply the requester could see. */
  @Column({ type: 'timestamp', nullable: true, name: 'first_response_at' })
  firstResponseAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'resolved_at' })
  resolvedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true, name: 'closed_at' })
  closedAt!: Date | null;

  /**
   * Bumped by anything the requester would notice — replies from either side
   * and status changes. Internal notes and triage don't move it. Orders the
   * admin queue and the requester's ticket list.
   */
  @Column({
    type: 'timestamp',
    name: 'last_activity_at',
    default: () => 'now()',
  })
  lastActivityAt!: Date;

  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;

  @OneToMany(() => ContactQueryEvent, (e) => e.query)
  events!: ContactQueryEvent[];
}
