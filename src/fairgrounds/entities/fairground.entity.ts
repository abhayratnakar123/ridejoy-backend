import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { LatLng, pointTransformer } from '../../db/transformers/point.transformer';

export type FairgroundSource = 'manual' | 'osm' | 'state_fair' | 'spreadsheet';

/** A US fairground. Indexes live in migration 1790900000000-CreateFairgrounds. */
@Entity('fairgrounds')
export class Fairground {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Lowercase slug; the public URL is /fairgrounds/{slug}. */
  @Column({ type: 'varchar', length: 64 })
  slug!: string;

  @Column({ type: 'varchar', length: 256 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true, name: 'street_address' })
  streetAddress!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  city!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  county!: string | null;

  /** Two-letter code, e.g. "WI". */
  @Column({ type: 'char', length: 2 })
  state!: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  zip!: string | null;

  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    transformer: pointTransformer,
  })
  location!: LatLng | null;

  @Column({ type: 'text', nullable: true, name: 'website_url' })
  websiteUrl!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  phone!: string | null;

  /** Many fair boards have a Facebook page and no website. */
  @Column({ type: 'text', nullable: true, name: 'facebook_url' })
  facebookUrl!: string | null;

  @Column({ type: 'varchar', length: 256, nullable: true })
  email!: string | null;

  @Column({ type: 'text', nullable: true, name: 'booking_url' })
  bookingUrl!: string | null;

  @Column({ type: 'varchar', length: 256, nullable: true, name: 'booking_contact' })
  bookingContact!: string | null;

  @Column({ type: 'text', nullable: true, name: 'office_hours' })
  officeHours!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'manual' })
  source!: FairgroundSource;

  @Column({ type: 'boolean', default: false, name: 'is_state_fair' })
  isStateFair!: boolean;

  /** "way/123", "node/456" or "relation/789" for rows from OpenStreetMap. */
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'osm_id' })
  osmId!: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'osm_raw' })
  osmRaw!: unknown | null;

  /** An admin has edited it: the OSM re-import leaves it alone. */
  @Column({ type: 'boolean', default: false, name: 'manually_edited' })
  manuallyEdited!: boolean;

  /** Shown on the public site. Every source arrives unpublished. */
  @Column({ type: 'boolean', default: false })
  published!: boolean;

  @Column({ type: 'timestamptz', nullable: true, name: 'archived_at' })
  archivedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true, name: 'archived_by' })
  archivedBy!: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
