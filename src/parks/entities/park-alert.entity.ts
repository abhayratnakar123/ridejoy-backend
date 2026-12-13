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

export type AlertCategory =
  | 'Information'
  | 'Caution'
  | 'Park Closure'
  | 'Danger';

@Entity('park_alerts')
@Index(['parkId', 'isActive'])
@Index(['npsId'], { unique: true })
export class ParkAlert {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'park_id' })
  parkId!: string;

  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;

  /** Null for alerts an admin added by hand. */
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'nps_id' })
  npsId!: string | null;

  @Column({ type: 'text' })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 32 })
  category!: AlertCategory;

  @Column({ type: 'text', nullable: true })
  url!: string | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @Column({ type: 'timestamp', nullable: true, name: 'last_indexed_at' })
  lastIndexedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
