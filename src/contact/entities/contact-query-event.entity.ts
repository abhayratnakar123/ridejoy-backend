import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type {
  TicketAuthorType,
  TicketEventType,
  TicketEventVisibility,
} from '../contact-ticket.constants';
import { ContactQuery } from './contact-query.entity';

/**
 * One entry in a support ticket's timeline: the opening, a reply from either
 * side, an internal note, or a status / assignment / triage change.
 */
@Entity('contact_query_events')
@Index(['queryId', 'createdAt'])
export class ContactQueryEvent {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ type: 'uuid', name: 'query_id' })
  queryId!: string;

  @ManyToOne(() => ContactQuery, (q) => q.events, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'query_id' })
  query!: ContactQuery;

  @Column({ type: 'varchar', length: 30 })
  type!: TicketEventType;

  @Column({ type: 'varchar', length: 10, default: 'public' })
  visibility!: TicketEventVisibility;

  @Column({ type: 'varchar', length: 10, name: 'author_type' })
  authorType!: TicketAuthorType;

  /** The requester or the admin who acted — both are `users` rows. Null for system events and anonymous requesters. */
  @Column({ type: 'uuid', nullable: true, name: 'author_user_id' })
  authorUserId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'author_user_id' })
  authorUser!: User | null;

  /** Reply or note text; for `assigned`, the assignee's email. */
  @Column({ type: 'text', nullable: true })
  body!: string | null;

  /** Previous value for change events (status, priority, category, assignee id). */
  @Column({ type: 'varchar', length: 40, nullable: true, name: 'from_value' })
  fromValue!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true, name: 'to_value' })
  toValue!: string | null;

  /**
   * Set explicitly rather than by the database: several events written in one
   * transaction would otherwise share `now()` and lose their order.
   */
  @Column({ type: 'timestamp', name: 'created_at', default: () => 'now()' })
  createdAt!: Date;
}
