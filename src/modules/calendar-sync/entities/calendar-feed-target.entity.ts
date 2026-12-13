import { Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Which RideJoy listings one linked calendar blocks. Usually one (the Airbnb
 * cabin ↔ the RideJoy cabin), but a whole-farm rental on another site can
 * block several at once.
 */
@Entity('calendar_feed_targets')
@Index('IDX_calendar_feed_targets_property', ['propertyId'])
export class CalendarFeedTarget {
  @PrimaryColumn({ name: 'feed_id', type: 'uuid' })
  feedId!: string;

  @PrimaryColumn({ name: 'property_id', type: 'uuid' })
  propertyId!: string;
}
