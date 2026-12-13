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

// We don't have a LineString transformer yet — store as raw GeoJSON jsonb-style:
// the column type is `geography(LineString,4326)`, but TypeORM will return WKT/EWKB
// strings. For now, columns of geography(LineString,4326) work without a transformer
// when used via raw query builder + ST_LineFromText / ST_AsGeoJSON. We don't need
// a typed accessor in this task — sync jobs in T45 will use raw SQL helpers.

@Entity('park_trails')
@Index(['osmId'], { unique: true, where: '"osm_id" IS NOT NULL' })
@Index(['parkId'])
export class ParkTrail {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'park_id' }) parkId!: string;
  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'osm_id' })
  osmId!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'irma_source' })
  irmaSource!: string | null;
  @Column({ type: 'varchar', length: 256, nullable: true }) name!:
    | string
    | null;

  // PostGIS geography column, no TypeORM transformer.
  // Sync jobs and queries will use raw SQL with ST_LineFromText / ST_AsGeoJSON.
  // TypeScript-side this is an opaque GeoJSON LineString or null.
  @Column({
    type: 'geography',
    spatialFeatureType: 'LineString',
    srid: 4326,
    nullable: true,
  })
  geometry!: unknown | null;

  @Column({ type: 'varchar', length: 64, nullable: true }) surface!:
    | string
    | null;
  @Column({ type: 'varchar', length: 32, nullable: true }) difficulty!:
    | string
    | null;
  @Column({ type: 'int', default: 0, name: 'length_meters' })
  lengthMeters!: number;
  @Column({ type: 'boolean', default: false, name: 'horse_friendly' })
  horseFriendly!: boolean;
  @Column({ type: 'boolean', default: false, name: 'bicycle_allowed' })
  bicycleAllowed!: boolean;
  @Column({ type: 'boolean', default: true, name: 'foot_allowed' })
  footAllowed!: boolean;
  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;
  @Column({ type: 'jsonb', nullable: true, name: 'osm_raw' }) osmRaw!:
    | unknown
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
