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

@Entity('park_things_to_do')
@Index(['npsId'], { unique: true })
@Index(['parkId'])
export class ParkThingToDo {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'park_id' }) parkId!: string;
  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;
  @Column({ type: 'varchar', length: 64, name: 'nps_id' }) npsId!: string;
  @Column({ type: 'text' }) title!: string;
  @Column({ type: 'text', nullable: true, name: 'short_description' })
  shortDescription!: string | null;
  @Column({ type: 'text', nullable: true, name: 'long_description' })
  longDescription!: string | null;
  @Column({ type: 'varchar', length: 128, nullable: true }) duration!:
    | string
    | null;
  @Column({ type: 'jsonb', nullable: true }) activities!: unknown | null;
  @Column({ type: 'text', nullable: true, name: 'season_description' })
  seasonDescription!: string | null;
  @Column({ type: 'text', nullable: true }) accessibility!: string | null;
  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;
  @Column({ type: 'jsonb', nullable: true, name: 'nps_raw' }) npsRaw!:
    | unknown
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
