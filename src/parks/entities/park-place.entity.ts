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

@Entity('park_places')
@Index(['npsId'], { unique: true })
@Index(['parkId'])
export class ParkPlace {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'park_id' }) parkId!: string;
  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;
  @Column({ type: 'varchar', length: 64, name: 'nps_id' }) npsId!: string;
  @Column({ type: 'text' }) title!: string;
  @Column({ type: 'text', nullable: true, name: 'body_text' }) bodyText!:
    | string
    | null;
  @Column({ type: 'text', nullable: true, name: 'listing_description' })
  listingDescription!: string | null;
  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    transformer: pointTransformer,
  })
  location!: LatLng | null;
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  amenities!: string[];
  @Column({ type: 'text', array: true, default: () => "'{}'" }) tags!: string[];
  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;
  @Column({ type: 'jsonb', nullable: true, name: 'nps_raw' }) npsRaw!:
    | unknown
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
