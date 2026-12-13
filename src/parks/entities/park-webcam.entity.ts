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

export type WebcamStatus = 'Active' | 'Inactive' | 'Unavailable';

@Entity('park_webcams')
@Index(['npsId'], { unique: true })
@Index(['parkId'])
export class ParkWebcam {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'park_id' }) parkId!: string;
  @ManyToOne(() => Park, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'park_id' })
  park!: Park;
  @Column({ type: 'varchar', length: 64, name: 'nps_id' }) npsId!: string;
  @Column({ type: 'text' }) title!: string;
  @Column({ type: 'text', nullable: true }) description!: string | null;
  @Column({ type: 'text', nullable: true, name: 'image_url' }) imageUrl!:
    | string
    | null;
  @Column({ type: 'text', nullable: true, name: 'stream_url' }) streamUrl!:
    | string
    | null;
  @Column({ type: 'boolean', default: false, name: 'is_streaming' })
  isStreaming!: boolean;
  @Column({ type: 'varchar', length: 32, default: 'Active' })
  status!: WebcamStatus;
  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;
  @Column({ type: 'jsonb', nullable: true, name: 'nps_raw' }) npsRaw!:
    | unknown
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
