import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Property } from '../properties/entities/property.entity';
import { CoHost } from '../cohosts/entities/co-host.entity';
import { HostListingCollection } from './entities/host-listing-collection.entity';
import { HostListingCollectionItem } from './entities/host-listing-collection-item.entity';
import type {
  CreateHostCollectionDto,
  HostCollectionResponseDto,
  UpdateHostCollectionDto,
} from './dto/host-collection.dto';

/** Plenty for organizing; stops a runaway client from making thousands. */
export const MAX_COLLECTIONS_PER_HOST = 50;

@Injectable()
export class HostCollectionsService {
  constructor(
    @InjectRepository(HostListingCollection)
    private readonly collections: Repository<HostListingCollection>,
    @InjectRepository(HostListingCollectionItem)
    private readonly items: Repository<HostListingCollectionItem>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(CoHost)
    private readonly coHosts: Repository<CoHost>,
    private readonly dataSource: DataSource,
  ) {}

  /** A host's collections, in their order, each with its listing ids. */
  async list(ownerId: string): Promise<HostCollectionResponseDto[]> {
    const rows = await this.collections.find({
      where: { ownerId },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    if (rows.length === 0) return [];
    const itemRows = await this.items.find({
      where: { collectionId: In(rows.map((r) => r.id)) },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const byCollection = new Map<string, string[]>();
    for (const item of itemRows) {
      const ids = byCollection.get(item.collectionId) ?? [];
      ids.push(item.propertyId);
      byCollection.set(item.collectionId, ids);
    }
    return rows.map((r) => this.toDto(r, byCollection.get(r.id) ?? []));
  }

  async create(
    ownerId: string,
    dto: CreateHostCollectionDto,
  ): Promise<HostCollectionResponseDto> {
    const existing = await this.collections.count({ where: { ownerId } });
    if (existing >= MAX_COLLECTIONS_PER_HOST) {
      throw new BadRequestException(
        `You can have up to ${MAX_COLLECTIONS_PER_HOST} collections.`,
      );
    }
    const propertyIds = await this.assertCanOrganize(
      ownerId,
      dto.propertyIds ?? [],
    );
    const saved = await this.dataSource.transaction(async (em) => {
      const collection = await em.save(
        em.create(HostListingCollection, {
          ownerId,
          name: dto.name,
          sortOrder: existing,
        }),
      );
      if (propertyIds.length > 0) {
        await em.insert(
          HostListingCollectionItem,
          propertyIds.map((propertyId, i) => ({
            collectionId: collection.id,
            propertyId,
            sortOrder: i,
          })),
        );
      }
      return collection;
    });
    return this.toDto(saved, propertyIds);
  }

  async update(
    ownerId: string,
    id: string,
    dto: UpdateHostCollectionDto,
  ): Promise<HostCollectionResponseDto> {
    const collection = await this.getOwned(ownerId, id);
    if (dto.name !== undefined) collection.name = dto.name;
    if (dto.sortOrder !== undefined) collection.sortOrder = dto.sortOrder;
    await this.collections.save(collection);
    return this.single(collection);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const collection = await this.getOwned(ownerId, id);
    await this.collections.delete({ id: collection.id });
  }

  /** Adds listings to the end of a collection; ones already in it stay put. */
  async addListings(
    ownerId: string,
    id: string,
    propertyIds: string[],
  ): Promise<HostCollectionResponseDto> {
    const collection = await this.getOwned(ownerId, id);
    const allowed = await this.assertCanOrganize(ownerId, propertyIds);
    const current = await this.items.find({ where: { collectionId: id } });
    const have = new Set(current.map((c) => c.propertyId));
    const fresh = allowed.filter((pid) => !have.has(pid));
    if (fresh.length > 0) {
      await this.items.insert(
        fresh.map((propertyId, i) => ({
          collectionId: id,
          propertyId,
          sortOrder: current.length + i,
        })),
      );
    }
    return this.single(collection);
  }

  /** Replaces a collection's listings (and their order) in one go. */
  async setListings(
    ownerId: string,
    id: string,
    propertyIds: string[],
  ): Promise<HostCollectionResponseDto> {
    const collection = await this.getOwned(ownerId, id);
    const allowed = await this.assertCanOrganize(ownerId, propertyIds);
    await this.dataSource.transaction(async (em) => {
      await em.delete(HostListingCollectionItem, { collectionId: id });
      if (allowed.length > 0) {
        await em.insert(
          HostListingCollectionItem,
          allowed.map((propertyId, i) => ({
            collectionId: id,
            propertyId,
            sortOrder: i,
          })),
        );
      }
    });
    return this.toDto(collection, allowed);
  }

  async removeListing(
    ownerId: string,
    id: string,
    propertyId: string,
  ): Promise<HostCollectionResponseDto> {
    const collection = await this.getOwned(ownerId, id);
    await this.items.delete({ collectionId: id, propertyId });
    return this.single(collection);
  }

  private async getOwned(
    ownerId: string,
    id: string,
  ): Promise<HostListingCollection> {
    const collection = await this.collections.findOne({ where: { id } });
    if (!collection || collection.ownerId !== ownerId) {
      throw new NotFoundException('Collection not found');
    }
    return collection;
  }

  private async single(
    collection: HostListingCollection,
  ): Promise<HostCollectionResponseDto> {
    const rows = await this.items.find({
      where: { collectionId: collection.id },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return this.toDto(
      collection,
      rows.map((r) => r.propertyId),
    );
  }

  /**
   * Hosts organize only listings they own or co-host. Returns the ids in the
   * order given, without duplicates.
   */
  private async assertCanOrganize(
    userId: string,
    propertyIds: string[],
  ): Promise<string[]> {
    const ids = [...new Set(propertyIds)];
    if (ids.length === 0) return [];
    const props = await this.properties.find({
      where: { id: In(ids) },
      select: ['id', 'ownerId', 'businessId'],
    });
    if (props.length !== ids.length) {
      throw new NotFoundException('One or more listings were not found');
    }
    const notOwned = props.filter((p) => p.ownerId !== userId);
    if (notOwned.length > 0) {
      const businessIds = [
        ...new Set(
          notOwned.map((p) => p.businessId).filter((b): b is string => !!b),
        ),
      ];
      const accepted = businessIds.length
        ? await this.coHosts.find({
            where: {
              businessId: In(businessIds),
              coHostUserId: userId,
              status: 'ACCEPTED',
            },
          })
        : [];
      const ok = new Set(accepted.map((c) => c.businessId));
      if (notOwned.some((p) => !p.businessId || !ok.has(p.businessId))) {
        throw new ForbiddenException('You can only organize your own listings');
      }
    }
    return ids;
  }

  private toDto(
    c: HostListingCollection,
    propertyIds: string[],
  ): HostCollectionResponseDto {
    return {
      id: c.id,
      name: c.name,
      sortOrder: c.sortOrder,
      propertyIds,
      count: propertyIds.length,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    };
  }
}
