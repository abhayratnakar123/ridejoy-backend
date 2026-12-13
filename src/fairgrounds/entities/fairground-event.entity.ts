import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Fairground } from './fairground.entity';

/** A horse show or other event at a fairground. Travelers see upcoming ones only. */
@Entity('fairground_events')
export class FairgroundEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'fairground_id' })
  fairgroundId!: string;

  @ManyToOne(() => Fairground, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'fairground_id' })
  fairground!: Fairground;

  @Column({ type: 'varchar', length: 256 })
  name!: string;

  /** Calendar dates ("2026-07-14"), kept as strings so no time zone shifts them. */
  @Column({ type: 'date', name: 'starts_on' })
  startsOn!: string;

  @Column({ type: 'date', name: 'ends_on' })
  endsOn!: string;

  /** e.g. "Barrel racing", "Hunter/Jumper", "4-H horse show". */
  @Column({ type: 'varchar', length: 128, nullable: true })
  discipline!: string | null;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'text', nullable: true })
  url!: string | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
