import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Another platform's calendar (Airbnb, VRBO, Hipcamp, Google…) that a host
 * linked to one listing. RideJoy reads it every 30 minutes and holds those
 * dates so nobody books them twice.
 */
@Entity('calendar_feeds')
@Index('IDX_calendar_feeds_property', ['propertyId'])
export class CalendarFeed {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  /** The host's label, e.g. "Airbnb". */
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'varchar', length: 2000 })
  url!: string;

  /**
   * How many of the listing's units one event on that calendar takes, e.g. one
   * stall. Null blocks the whole listing — right for a cabin, and the safe
   * default for any listing that represents the same space everywhere.
   */
  @Column({ type: 'integer', nullable: true })
  units!: number | null;

  @Column({ name: 'last_synced_at', type: 'timestamptz', nullable: true })
  lastSyncedAt!: Date | null;

  /** 'ok' | 'error' | null (not tried yet). */
  @Column({ name: 'last_status', type: 'varchar', length: 10, nullable: true })
  lastStatus!: 'ok' | 'error' | null;

  @Column({ name: 'last_error', type: 'varchar', length: 300, nullable: true })
  lastError!: string | null;

  @Column({ name: 'event_count', type: 'integer', default: 0 })
  eventCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
