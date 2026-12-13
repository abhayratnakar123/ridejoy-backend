import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  LatLng,
  pointTransformer,
} from '../../db/transformers/point.transformer';
import { Park } from './park.entity';

@Entity('park_campgrounds')
@Index(['npsId'], { unique: true })
@Index(['parkId'])
export class ParkCampground {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'park_id' })
  parkId!: string;

  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;

  /** Null for campgrounds an admin added by hand. */
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'nps_id' })
  npsId!: string | null;

  @Column({ type: 'varchar', length: 256 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text', nullable: true })
  url!: string | null;

  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    transformer: pointTransformer,
  })
  location!: LatLng | null;

  @Column({ type: 'int', default: 0, name: 'total_sites' })
  totalSites!: number;

  @Column({ type: 'int', default: 0, name: 'horse_sites' })
  horseSites!: number;

  @Column({ type: 'int', default: 0, name: 'group_sites' })
  groupSites!: number;

  @Column({ type: 'int', default: 0, name: 'tent_only_sites' })
  tentOnlySites!: number;

  @Column({ type: 'int', default: 0, name: 'electrical_hookup_sites' })
  electricalHookupSites!: number;

  @Column({ type: 'int', default: 0, name: 'rv_only_sites' })
  rvOnlySites!: number;

  @Column({ type: 'int', default: 0, name: 'walk_boat_sites' })
  walkBoatSites!: number;

  @Column({ type: 'int', default: 0, name: 'other_sites' })
  otherSites!: number;

  @Column({ type: 'jsonb', nullable: true })
  amenities!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  accessibility!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  fees!: unknown | null;

  @Column({ type: 'text', nullable: true, name: 'reservation_info' })
  reservationInfo!: string | null;

  @Column({ type: 'text', nullable: true, name: 'reservation_url' })
  reservationUrl!: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'operating_hours' })
  operatingHours!: unknown | null;

  @Column({ type: 'jsonb', nullable: true })
  addresses!: unknown | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @Column({ type: 'jsonb', nullable: true, name: 'nps_raw' })
  npsRaw!: unknown | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
