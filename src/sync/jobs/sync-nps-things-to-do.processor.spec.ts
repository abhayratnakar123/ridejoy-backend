import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkThingToDo } from '../../parks/entities/park-thing-to-do.entity';
import { upsertNpsThingToDo } from './sync-nps-things-to-do.processor';

describe('upsertNpsThingToDo (integration)', () => {
  let ds: DataSource;
  let thingsToDo: Repository<ParkThingToDo>;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park, ParkThingToDo],
      synchronize: false,
    });
    await ds.initialize();
    thingsToDo = ds.getRepository(ParkThingToDo);
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await thingsToDo.delete({ npsId: 'ttd-test' });
    await parks.delete({ parkCode: 'ttdtest' });
    await parks.save(
      parks.create({
        parkCode: 'ttdtest',
        fullName: 'ThingsToDo Test',
        states: [],
        isActive: true,
      }),
    );
  });

  it('inserts a thing-to-do with short and long descriptions', async () => {
    const result = await upsertNpsThingToDo(thingsToDo, parks, {
      id: 'ttd-test',
      title: 'Hike the Grand Loop',
      parkCode: 'ttdtest',
      shortDescription: 'A great hike',
      longDescription:
        'A very long description of the hike through scenic terrain.',
      duration: '4-6 Hours',
      seasonDescription: 'Best in summer',
    });
    expect(result?.title).toBe('Hike the Grand Loop');
    expect(result?.shortDescription).toBe('A great hike');
    expect(result?.duration).toBe('4-6 Hours');
  });

  it('skips things-to-do whose park does not exist', async () => {
    const result = await upsertNpsThingToDo(thingsToDo, parks, {
      id: 'ttd-test',
      title: 'Nowhere',
      parkCode: 'doesnotexist',
    });
    expect(result).toBeNull();
  });
});
