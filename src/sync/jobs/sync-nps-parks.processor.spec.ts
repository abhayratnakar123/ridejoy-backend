import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { isSyncFrozen, upsertNpsPark } from './sync-nps-parks.processor';
import { NpsParkResponseItem } from '../nps/nps.types';

describe('upsertNpsPark', () => {
  let ds: DataSource;
  let repo: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park],
      synchronize: false,
    });
    await ds.initialize();
    repo = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await repo.delete({ parkCode: 'yelltest' });
  });

  it('inserts a new park from an NPS payload', async () => {
    const item: NpsParkResponseItem = {
      id: 'abcd',
      parkCode: 'yelltest',
      fullName: 'Yellowstone Test',
      states: 'WY,MT,ID',
      latitude: '44.42',
      longitude: '-110.58',
      designation: 'National Park',
      activities: [{ id: 'a', name: 'Horseback Riding' }],
    };
    await upsertNpsPark(repo, item);
    const found = await repo.findOneByOrFail({ parkCode: 'yelltest' });
    expect(found.states).toEqual(['WY', 'MT', 'ID']);
    expect(found.location?.lat).toBeCloseTo(44.42, 4);
    expect(found.hasHorseActivity).toBe(true);
  });

  it('updates an existing park by parkCode (idempotent)', async () => {
    await upsertNpsPark(repo, {
      id: 'abcd',
      parkCode: 'yelltest',
      fullName: 'Yellowstone Test',
    });
    await upsertNpsPark(repo, {
      id: 'abcd',
      parkCode: 'yelltest',
      fullName: 'Yellowstone Test (renamed)',
    });
    const all = await repo.findBy({ parkCode: 'yelltest' });
    expect(all).toHaveLength(1);
    expect(all[0].fullName).toBe('Yellowstone Test (renamed)');
  });

  it('leaves a locked park alone apart from its raw payload', async () => {
    await upsertNpsPark(repo, { id: 'abcd', parkCode: 'yelltest', fullName: 'Yellowstone Test' });
    await repo.update({ parkCode: 'yelltest' }, { fullName: 'Admin name', manuallyManaged: true });

    await upsertNpsPark(repo, { id: 'abcd', parkCode: 'yelltest', fullName: 'NPS name' });

    const found = await repo.findOneByOrFail({ parkCode: 'yelltest' });
    expect(found.fullName).toBe('Admin name');
    expect((found.npsRaw as { fullName: string }).fullName).toBe('NPS name');
  });

  it('never revives an archived park', async () => {
    await upsertNpsPark(repo, { id: 'abcd', parkCode: 'yelltest', fullName: 'Yellowstone Test' });
    await repo.update({ parkCode: 'yelltest' }, { isActive: false, archivedAt: new Date() });

    await upsertNpsPark(repo, { id: 'abcd', parkCode: 'yelltest', fullName: 'NPS name' });

    const found = await repo.findOneByOrFail({ parkCode: 'yelltest' });
    expect(found.isActive).toBe(false);
    expect(found.fullName).toBe('Yellowstone Test');
  });
});

describe('isSyncFrozen', () => {
  it('is frozen when locked or archived, and treats missing values as neither', () => {
    expect(isSyncFrozen({ manuallyManaged: true, archivedAt: null })).toBe(true);
    expect(isSyncFrozen({ manuallyManaged: false, archivedAt: new Date() })).toBe(true);
    expect(isSyncFrozen({ manuallyManaged: false, archivedAt: null })).toBe(false);
    expect(isSyncFrozen({})).toBe(false);
  });
});
