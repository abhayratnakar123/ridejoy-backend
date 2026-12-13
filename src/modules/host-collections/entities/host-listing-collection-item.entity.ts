import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { HostListingCollection } from './host-listing-collection.entity';

/** One listing in one host collection. */
@Entity('host_listing_collection_items')
@Index(['propertyId'])
export class HostListingCollectionItem {
  @PrimaryColumn({ type: 'uuid', name: 'collection_id' })
  collectionId!: string;

  @PrimaryColumn({ type: 'uuid', name: 'property_id' })
  propertyId!: string;

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder!: number;

  @ManyToOne(() => HostListingCollection, (c) => c.items, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'collection_id' })
  collection?: HostListingCollection;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
