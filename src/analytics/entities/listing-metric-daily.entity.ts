import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

/**
 * Per-property, per-day rollup of user_events + favorites, filled by the
 * nightly analytics cron. The dashboard reads this for history/charting so
 * it never has to scan the raw event stream over long ranges.
 */
@Entity('listing_metrics_daily')
@Unique(['propertyId', 'day'])
@Index(['ownerId', 'day'])
export class ListingMetricDaily {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'property_id' })
  propertyId!: string;

  @Column({ type: 'uuid', name: 'owner_id' })
  ownerId!: string;

  @Column({ type: 'date' })
  day!: string;

  @Column({ type: 'int', default: 0 })
  views!: number;

  @Column({ type: 'int', default: 0 })
  saves!: number;

  @Column({ type: 'int', default: 0 })
  inquiries!: number;
}
