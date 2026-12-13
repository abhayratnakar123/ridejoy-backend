import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { HostCollectionsService } from './host-collections.service';

function setup(opts: {
  properties?: { id: string; ownerId: string; businessId: string | null }[];
  coHosts?: { businessId: string }[];
  collection?: { id: string; ownerId: string; name: string } | null;
  items?: { collectionId: string; propertyId: string }[];
}) {
  const collections = {
    count: jest.fn().mockResolvedValue(0),
    findOne: jest.fn().mockResolvedValue(opts.collection ?? null),
    find: jest.fn().mockResolvedValue(opts.collection ? [opts.collection] : []),
    save: jest.fn((c) => Promise.resolve(c)),
    delete: jest.fn().mockResolvedValue({}),
  };
  const items = {
    find: jest.fn().mockResolvedValue(opts.items ?? []),
    insert: jest.fn().mockResolvedValue({}),
    delete: jest.fn().mockResolvedValue({}),
  };
  const properties = {
    find: jest.fn().mockResolvedValue(opts.properties ?? []),
  };
  const coHosts = { find: jest.fn().mockResolvedValue(opts.coHosts ?? []) };
  const em = {
    create: jest.fn((_e, v) => v),
    save: jest.fn((v) => Promise.resolve({ ...v, id: 'c-new' })),
    insert: jest.fn().mockResolvedValue({}),
    delete: jest.fn().mockResolvedValue({}),
  };
  const dataSource = {
    transaction: jest.fn((fn: (m: typeof em) => unknown) => fn(em)),
  };
  const service = new HostCollectionsService(
    collections as never,
    items as never,
    properties as never,
    coHosts as never,
    dataSource as never,
  );
  return { service, collections, items, em };
}

describe('HostCollectionsService', () => {
  it('creates a collection with the host’s own listings', async () => {
    const { service, em } = setup({
      properties: [
        { id: 'p1', ownerId: 'h1', businessId: null },
        { id: 'p2', ownerId: 'h1', businessId: null },
      ],
    });
    const out = await service.create('h1', {
      name: 'Ireland 2027',
      propertyIds: ['p1', 'p2', 'p1'],
    });
    expect(out.name).toBe('Ireland 2027');
    expect(out.propertyIds).toEqual(['p1', 'p2']);
    expect(em.insert).toHaveBeenCalledTimes(1);
  });

  it("won't add someone else's listing", async () => {
    const { service } = setup({
      properties: [{ id: 'p9', ownerId: 'other', businessId: null }],
    });
    await expect(
      service.create('h1', { name: 'Mine', propertyIds: ['p9'] }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lets an accepted co-host organize the business listings', async () => {
    const { service } = setup({
      properties: [{ id: 'p5', ownerId: 'owner', businessId: 'b1' }],
      coHosts: [{ businessId: 'b1' }],
    });
    const out = await service.create('h1', {
      name: 'Shared',
      propertyIds: ['p5'],
    });
    expect(out.propertyIds).toEqual(['p5']);
  });

  it("hides another host's collection", async () => {
    const { service } = setup({
      collection: { id: 'c1', ownerId: 'other', name: 'Theirs' },
    });
    await expect(service.update('h1', 'c1', { name: 'x' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('adds only listings that are not already in the collection', async () => {
    const { service, items } = setup({
      collection: { id: 'c1', ownerId: 'h1', name: 'Clinics' },
      properties: [
        { id: 'p1', ownerId: 'h1', businessId: null },
        { id: 'p2', ownerId: 'h1', businessId: null },
      ],
      items: [{ collectionId: 'c1', propertyId: 'p1' }],
    });
    await service.addListings('h1', 'c1', ['p1', 'p2']);
    expect(items.insert).toHaveBeenCalledWith([
      { collectionId: 'c1', propertyId: 'p2', sortOrder: 1 },
    ]);
  });
});
