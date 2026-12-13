import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export const UserEventType = {
  listing_view: 'listing_view',
  profile_view: 'profile_view',
  search_performed: 'search_performed',
  inquiry_sent: 'inquiry_sent',
  /**
   * A reel was watched. Higher volume than the others by an order of magnitude
   * — one per swipe — so expect `user_events` to grow much faster once the
   * feed ships, and plan a rollup or retention window before it matters.
   */
  memory_view: 'memory_view',
  // Sent by the traveler app through POST /traveler/events (first-party only;
  // nothing leaves RideJoy). Session + device ids ride in session_id / data.
  app_open: 'app_open',
  app_background: 'app_background',
  screen_view: 'screen_view',
  tap: 'tap',
  filters_applied: 'filters_applied',
  map_opened: 'map_opened',
  park_view: 'park_view',
  fairground_view: 'fairground_view',
  route_planned: 'route_planned',
  favorite_added: 'favorite_added',
  favorite_removed: 'favorite_removed',
  checkout_started: 'checkout_started',
  checkout_left: 'checkout_left',
  share: 'share',
  /** A trip typed into the smart search box (server-logged). */
  smart_search: 'smart_search',
  // Sent by the website through the same endpoint, with data.platform = 'web'
  // and data.deviceId = an anonymous per-browser visitor id.
  page_view: 'page_view',
  book_click: 'book_click',
  signup_started: 'signup_started',
  signup_completed: 'signup_completed',
  checkout_paid: 'checkout_paid',
} as const;

/** Event types the app may send itself. Server-logged types stay server-only. */
export const CLIENT_EVENT_TYPES: readonly UserEventType[] = [
  'app_open',
  'app_background',
  'screen_view',
  'tap',
  'filters_applied',
  'map_opened',
  'park_view',
  'fairground_view',
  'route_planned',
  'favorite_added',
  'favorite_removed',
  'checkout_started',
  'checkout_left',
  'share',
  'page_view',
  'book_click',
  'signup_started',
  'signup_completed',
  'checkout_paid',
];
export type UserEventType = (typeof UserEventType)[keyof typeof UserEventType];

/**
 * Append-only first-party event stream powering host-facing analytics
 * (dashboard visibility card, opportunity radar). Deliberately FK-free:
 * events may reference deleted subjects and anonymous actors, and inserts
 * must never fail a user-facing request.
 *
 * `ownerId` is the denormalized host id of the subject — it lets every
 * host-dashboard query hit one composite index instead of joining back
 * through properties.
 */
@Entity('user_events')
@Index(['ownerId', 'eventType', 'createdAt'])
@Index(['subjectType', 'subjectId', 'createdAt'])
export class UserEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 40, name: 'event_type' })
  eventType!: UserEventType;

  /** Logged-in user who performed the action; null for anonymous browsing. */
  @Column({ type: 'uuid', name: 'actor_id', nullable: true })
  actorId!: string | null;

  /** Client-supplied session id (future dedupe); optional. */
  @Column({ type: 'varchar', length: 64, name: 'session_id', nullable: true })
  sessionId!: string | null;

  /** What was acted on: 'property' | 'host' | 'search'. */
  @Column({ type: 'varchar', length: 20, name: 'subject_type', nullable: true })
  subjectType!: string | null;

  @Column({ type: 'uuid', name: 'subject_id', nullable: true })
  subjectId!: string | null;

  /** Denormalized host id owning the subject (null for searches). */
  @Column({ type: 'uuid', name: 'owner_id', nullable: true })
  ownerId!: string | null;

  /** Event payload — e.g. search filters, result count. */
  @Column({ type: 'jsonb', nullable: true })
  data!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
