import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Park } from './park.entity';

@Entity('park_photos')
@Index(['parkId', 'sortOrder'])
export class ParkPhoto {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'park_id' })
  parkId!: string;

  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;

  @Column({ type: 'text', name: 'r2_path', nullable: true })
  r2Path!: string | null;

  @Column({ type: 'text', name: 'nps_source_url', nullable: true })
  npsSourceUrl!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  credit!: string | null;

  @Column({ type: 'text', nullable: true })
  caption!: string | null;

  @Column({ type: 'text', name: 'alt_text', nullable: true })
  altText!: string | null;

  @Column({ type: 'int', default: 0, name: 'sort_order' })
  sortOrder!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
