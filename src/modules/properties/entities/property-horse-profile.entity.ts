import {
  Column,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Property } from './property.entity';

@Entity('property_horse_profiles')
@Index(['propertyId'])
export class PropertyHorseProfile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', unique: true, name: 'property_id' })
  propertyId!: string;

  // Stall Information
  @Column({ type: 'integer', nullable: true, name: 'horse_capacity' })
  horseCapacity!: number | null;

  @Column({ type: 'integer', nullable: true, name: 'stalls_available' })
  stallsAvailable!: number | null;

  @Column({ type: 'varchar', nullable: true, name: 'stall_type' })
  stallType!: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'stall_dimensions',
  })
  stallDimensions!: string | null;

  // Pasture
  @Column({ type: 'boolean', default: false, name: 'pasture_available' })
  pastureAvailable!: boolean;

  @Column('double precision', { nullable: true, name: 'pasture_size_acres' })
  pastureSizeAcres!: number | null;

  // Turnout
  @Column({ type: 'boolean', default: false, name: 'turnout_available' })
  turnoutAvailable!: boolean;

  @Column({ type: 'varchar', nullable: true, name: 'turnout_hours' })
  turnoutHours!: string | null;

  // Riding Arena
  @Column({ type: 'boolean', default: false, name: 'riding_arena' })
  ridingArena!: boolean;

  @Column({ type: 'varchar', nullable: true, name: 'arena_type' })
  arenaType!: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'arena_dimensions',
  })
  arenaDimensions!: string | null;

  @Column('text', { array: true, default: () => "'{}'", name: 'arena_surface' })
  arenaSurface!: string[];

  // Round Pen
  @Column({ type: 'boolean', default: false, name: 'round_pen' })
  roundPen!: boolean;

  @Column({ type: 'integer', nullable: true, name: 'round_pen_size' })
  roundPenSize!: number | null;

  // Trails
  @Column({ type: 'boolean', default: false, name: 'trails_available' })
  trailsAvailable!: boolean;

  @Column({ type: 'text', nullable: true, name: 'trail_access' })
  trailAccess!: string | null;

  // Horse Care Facilities
  @Column({ type: 'boolean', default: false, name: 'wash_rack' })
  washRack!: boolean;

  @Column({ type: 'boolean', default: false, name: 'hot_water_in_wash_rack' })
  hotWaterInWashRack!: boolean;

  @Column({ type: 'boolean', default: false, name: 'tack_room' })
  tackRoom!: boolean;

  @Column({ type: 'boolean', default: false, name: 'feed_storage' })
  feedStorage!: boolean;

  @Column({ type: 'boolean', default: false, name: 'hay_storage' })
  hayStorage!: boolean;

  // Trailer & RV
  @Column({ type: 'boolean', default: false, name: 'trailer_parking' })
  trailerParking!: boolean;

  @Column({ type: 'boolean', default: false, name: 'trailer_hookups' })
  trailerHookups!: boolean;

  @Column('text', {
    array: true,
    default: () => "'{}'",
    name: 'trailer_hookup_types',
  })
  trailerHookupTypes!: string[];

  @Column({ type: 'integer', nullable: true, name: 'trailer_size_limit' })
  trailerSizeLimit!: number | null;

  // Horse Services
  @Column({ type: 'boolean', default: false, name: 'feed_provided' })
  feedProvided!: boolean;

  @Column({ type: 'varchar', nullable: true, name: 'feed_type' })
  feedType!: string | null;

  @Column({ type: 'boolean', default: false, name: 'blanketing_service' })
  blanketingService!: boolean;

  @Column({ type: 'boolean', default: false, name: 'holding_for_farrier' })
  holdingForFarrier!: boolean;

  @Column({ type: 'boolean', default: false, name: 'holding_for_vet' })
  holdingForVet!: boolean;

  @Column({ type: 'boolean', default: false, name: 'overnight_supervision' })
  overnightSupervision!: boolean;

  @Column({ type: 'boolean', default: false, name: 'grooming_available' })
  groomingAvailable!: boolean;

  // Relation
  @OneToOne(() => Property, (p) => p.horseProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property!: Property;
}
