import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkCampground } from '../../parks/entities/park-campground.entity';
import { upsertNpsCampground } from './sync-nps-campgrounds.processor';

describe('upsertNpsCampground (integration)', () => {
  let ds: DataSource;
  let campgrounds: Repository<ParkCampground>;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park, ParkCampground],
      synchronize: false,
    });
    await ds.initialize();
    campgrounds = ds.getRepository(ParkCampground);
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await campgrounds.delete({ npsId: 'cg-test' });
    await parks.delete({ parkCode: 'cgtest' });
    await parks.save(
      parks.create({
        parkCode: 'cgtest',
        fullName: 'CG Test',
        states: [],
        isActive: true,
      }),
    );
  });

  it('inserts a campground with parsed site counts', async () => {
    const result = await upsertNpsCampground(campgrounds, parks, {
      id: 'cg-test',
      name: 'Bridge Bay',
      parkCode: 'cgtest',
      campsites: { totalSites: '420', horse: '8', group: '5' },
    });
    expect(result?.totalSites).toBe(420);
    expect(result?.horseSites).toBe(8);
    expect(result?.groupSites).toBe(5);
  });
});
