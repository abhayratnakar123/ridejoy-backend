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

export type ArenaKind = 'indoor' | 'outdoor' | 'covered';
export const ARENA_KINDS: ArenaKind[] = ['indoor', 'outdoor', 'covered'];

@Entity('fairground_arenas')
export class FairgroundArena {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'fairground_id' })
  fairgroundId!: string;

  @ManyToOne(() => Fairground, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'fairground_id' })
  fairground!: Fairground;

  @Column({ type: 'varchar', length: 256 })
  name!: string;

  @Column({ type: 'varchar', length: 16, default: 'outdoor' })
  kind!: ArenaKind;

  @Column({ type: 'int', nullable: true, name: 'length_ft' })
  lengthFt!: number | null;

  @Column({ type: 'int', nullable: true, name: 'width_ft' })
  widthFt!: number | null;

  /** e.g. "Sand", "Sand/clay mix", "Dirt". */
  @Column({ type: 'varchar', length: 128, nullable: true })
  footing!: string | null;

  @Column({ type: 'boolean', default: false })
  lighted!: boolean;

  /** Grandstand seats, when known. */
  @Column({ type: 'int', nullable: true })
  seating!: number | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ type: 'int', default: 0, name: 'sort_order' })
  sortOrder!: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
