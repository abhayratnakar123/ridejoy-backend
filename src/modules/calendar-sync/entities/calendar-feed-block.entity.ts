import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One busy range read from a linked calendar. Replaced wholesale on every
 * sync. Only dates are kept: no guest names or details from the other site.
 */
@Entity('calendar_feed_blocks')
@Index('IDX_calendar_feed_blocks_lookup', [
  'propertyId',
  'startDate',
  'endDate',
])
@Index('IDX_calendar_feed_blocks_feed', ['feedId'])
export class CalendarFeedBlock {
  @PrimaryGeneratedColumn('uuid') id!: string;

  @Column({ name: 'feed_id', type: 'uuid' })
  feedId!: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId!: string;

  @Column({ name: 'start_date', type: 'date' })
  startDate!: string;

  /** Exclusive: the first free date. */
  @Column({ name: 'end_date', type: 'date' })
  endDate!: string;
}
