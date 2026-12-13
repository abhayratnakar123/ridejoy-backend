import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Property } from './property.entity';

@Entity('property_calendars')
@Unique(['propertyId', 'date'])
@Index(['propertyId'])
@Index(['date'])
export class PropertyCalendar {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'property_id' })
  propertyId!: string;

  @Column({ type: 'date' })
  date!: Date;

  @Column({ type: 'boolean', default: true, name: 'is_available' })
  isAvailable!: boolean;

  @Column({ type: 'boolean', default: false, name: 'is_blocked' })
  isBlocked!: boolean;

  /**
   * True when the block was written by the booking engine (the date sold out),
   * false when the HOST blocked the date by hand.
   *
   * Without this flag the two are indistinguishable, and cancelling a booking
   * would clear a host's own blackout date along with the automatic one.
   */
  @Column({ type: 'boolean', default: false, name: 'is_auto_blocked' })
  isAutoBlocked!: boolean;

  @Column('double precision', { nullable: true, name: 'price_override' })
  priceOverride!: number | null;

  @Column({ type: 'varchar', nullable: true, name: 'start_time' })
  startTime!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'end_time' })
  endTime!: string | null;

  @Column({ type: 'varchar', nullable: true })
  notes!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => Property, (p) => p.calendar, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property!: Property;
}
