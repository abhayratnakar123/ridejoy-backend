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
import { Park } from './park.entity';

export type WaterFeatureType =
  | 'lake'
  | 'river'
  | 'stream'
  | 'spring'
  | 'waterfall'
  | 'other';

@Entity('park_water_features')
@Index(['osmId'], { unique: true })
@Index(['parkId'])
export class ParkWaterFeature {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'park_id' }) parkId!: string;
  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;
  @Column({ type: 'varchar', length: 64, name: 'osm_id' }) osmId!: string;
  @Column({ type: 'varchar', length: 256, nullable: true }) name!:
    | string
    | null;
  @Column({ type: 'varchar', length: 32, name: 'feature_type' })
  featureType!: WaterFeatureType;

  // Mixed geometry — Point for springs, LineString for streams/rivers, Polygon/MultiPolygon for lakes.
  // Stored as generic Geometry; sync jobs use raw SQL.
  @Column({
    type: 'geography',
    nullable: true,
  })
  geometry!: unknown | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;
  @Column({ type: 'jsonb', nullable: true, name: 'osm_raw' }) osmRaw!:
    | unknown
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
