import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Property } from './property.entity';

@Entity('property_media')
@Index(['propertyId'])
@Index(['mediaType'])
@Index(['isCover'])
export class PropertyMedia {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'property_id' })
  propertyId!: string;

  @Column({ type: 'varchar', name: 'media_type' })
  mediaType!: string;

  @Column({ type: 'varchar', nullable: true })
  category!: string | null;

  @Column({ type: 'varchar' })
  url!: string;

  @Column({ type: 'varchar', nullable: true })
  caption!: string | null;

  @Column({ type: 'varchar', nullable: true, name: 'alt_text' })
  altText!: string | null;

  @Column({ type: 'integer', default: 0, name: 'display_order' })
  displayOrder!: number;

  @Column({ type: 'boolean', default: false, name: 'is_cover' })
  isCover!: boolean;

  @Column({ type: 'boolean', default: true, name: 'is_public' })
  isPublic!: boolean;

  @Column({ type: 'integer', nullable: true })
  width!: number | null;

  @Column({ type: 'integer', nullable: true })
  height!: number | null;

  @Column({ type: 'integer', nullable: true, name: 'file_size' })
  fileSize!: number | null;

  @Column({ type: 'varchar', nullable: true, name: 'mime_type' })
  mimeType!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @ManyToOne(() => Property, (p) => p.media, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property!: Property;
}
