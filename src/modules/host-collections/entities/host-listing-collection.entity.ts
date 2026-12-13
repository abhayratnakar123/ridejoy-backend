import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { HostListingCollectionItem } from './host-listing-collection-item.entity';

/**
 * A host's own named list of their listings ("Ireland 2027", "Summer
 * clinics"). Purely for organizing: travelers never see these. A listing can
 * sit in any number of collections.
 */
@Entity('host_listing_collections')
@Index(['ownerId', 'sortOrder'])
export class HostListingCollection {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'owner_id' })
  ownerId!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder!: number;

  @OneToMany(() => HostListingCollectionItem, (item) => item.collection)
  items?: HostListingCollectionItem[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
