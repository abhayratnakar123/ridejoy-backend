import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Fairground } from './fairground.entity';

@Entity('fairground_photos')
export class FairgroundPhoto {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'fairground_id' })
  fairgroundId!: string;

  @ManyToOne(() => Fairground, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'fairground_id' })
  fairground!: Fairground;

  /** Cloudinary URL of the admin's upload. */
  @Column({ type: 'text' })
  url!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  credit!: string | null;

  @Column({ type: 'text', nullable: true })
  caption!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true, name: 'alt_text' })
  altText!: string | null;

  @Column({ type: 'int', default: 0, name: 'sort_order' })
  sortOrder!: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
