import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  LatLng,
  pointTransformer,
} from '../../db/transformers/point.transformer';
import {
  multiPolygonTransformer,
  GeoJsonMultiPolygon,
} from '../../db/transformers/multi-polygon.transformer';

@Entity('parks')
export class Park {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 32, name: 'park_code' })
  parkCode!: string;

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'nps_id' })
  npsId!: string | null;

  @Column({ type: 'varchar', length: 256, name: 'full_name' })
  fullName!: string;

  @Column({ type: 'varchar', length: 256, nullable: true })
  name!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  designation!: string | null;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  states!: string[];

  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    transformer: pointTransformer,
  })
  location!: LatLng | null;

  @Column({
    type: 'geography',
    spatialFeatureType: 'MultiPolygon',
    srid: 4326,
    nullable: true,
    transformer: multiPolygonTransformer,
  })
  boundary!: GeoJsonMultiPolygon | null;

  @Column({ type: 'text', nullable: true, name: 'directions_info' })
  directionsInfo!: string | null;

  @Column({ type: 'text', nullable: true, name: 'directions_url' })
  directionsUrl!: string | null;

  @Column({ type: 'text', nullable: true, name: 'weather_info' })
  weatherInfo!: string | null;

  @Column({ type: 'text', nullable: true, name: 'nps_url' })
  npsUrl!: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'operating_hours' })
  operatingHours!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  contacts!: unknown | null;

  @Column({ type: 'jsonb', nullable: true, name: 'entrance_fees' })
  entranceFees!: unknown | null;

  @Column({ type: 'jsonb', nullable: true, name: 'entrance_passes' })
  entrancePasses!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  addresses!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  activities!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  topics!: unknown | null;

  @Column({ type: 'boolean', default: false, name: 'has_horse_activity' })
  hasHorseActivity!: boolean;

  @Column({ type: 'boolean', default: false, name: 'has_horse_camping' })
  hasHorseCamping!: boolean;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @Index({ unique: true, where: 'xl_destination_id IS NOT NULL' })
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'xl_destination_id' })
  xlDestinationId!: string | null;

  @Column({ type: 'boolean', default: false, name: 'xl_approved' })
  xlApproved!: boolean;

  @Column({ type: 'text', nullable: true, name: 'xl_primary_url' })
  xlPrimaryUrl!: string | null;

  @Column({ type: 'text', nullable: true, name: 'xl_secondary_url' })
  xlSecondaryUrl!: string | null;

  @Column({ type: 'text', nullable: true, name: 'street_address' })
  streetAddress!: string | null;

  /** Admin-entered town; the NPS sync never writes it. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  city!: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'xl_editorial' })
  xlEditorial!: {
    takeaway?: string;
    arrival?: string;
    riding?: string;
    stay?: string;
    regulations?: string;
    planning?: string;
    rideableTerrain?: string;
    trailerParking?: string;
    horsesProvided?: boolean;
    cityArea?: string;
  } | null;

  @Column({ type: 'jsonb', nullable: true, name: 'nps_raw' })
  npsRaw!: unknown | null;

  /** Locked against the nightly NPS sync: an admin owns this park's fields,
   *  photos and boundary. Set automatically when an admin edits NPS data. */
  @Column({ type: 'boolean', default: false, name: 'manually_managed' })
  manuallyManaged!: boolean;

  @Column({ type: 'timestamptz', nullable: true, name: 'managed_at' })
  managedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'managed_by' })
  managedBy!: string | null;

  /** Admin "delete". Archived parks are inactive and never revived by sync. */
  @Column({ type: 'timestamptz', nullable: true, name: 'archived_at' })
  archivedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'archived_by' })
  archivedBy!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
