import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Property } from '../../modules/properties/entities/property.entity';

export type ListingStatus =
  | 'draft'
  | 'pending_approval'
  | 'published'
  | 'changes_requested'
  | 'rejected'
  | 'unpublished';

@Entity('listings')
@Index(['status', 'submittedAt'])
@Index(['hostId'])
export class Listing {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid', name: 'host_id' }) hostId!: string;
  @Column({ type: 'uuid', name: 'property_id', nullable: true, unique: true }) propertyId!: string | null;
  @OneToOne(() => Property, (p) => p.listing, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property!: Property;
  @Column({ type: 'varchar', length: 256 }) title!: string;
  @Column({ type: 'text', nullable: true }) description!: string | null;
  @Column({
    type: 'enum',
    enum: [
      'draft',
      'pending_approval',
      'published',
      'changes_requested',
      'rejected',
      'unpublished',
    ],
    enumName: 'listings_status_enum',
    default: 'draft',
  })
  status!: ListingStatus;
  @Column({ type: 'timestamp', nullable: true, name: 'submitted_at' })
  submittedAt!: Date | null;
  @Column({ type: 'text', nullable: true, name: 'admin_notes' }) adminNotes!:
    | string
    | null;
  @CreateDateColumn({ name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt!: Date;
}
