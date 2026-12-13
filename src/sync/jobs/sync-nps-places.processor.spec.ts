import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkPlace } from '../../parks/entities/park-place.entity';
import { upsertNpsPlace } from './sync-nps-places.processor';

describe('upsertNpsPlace (integration)', () => {
  let ds: DataSource;
  let places: Repository<ParkPlace>;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park, ParkPlace],
      synchronize: false,
    });
    await ds.initialize();
    places = ds.getRepository(ParkPlace);
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await places.delete({ npsId: 'p-test' });
    await parks.delete({ parkCode: 'placetest' });
    await parks.save(
      parks.create({
        parkCode: 'placetest',
        fullName: 'Place Test',
        states: [],
        isActive: true,
      }),
    );
  });

  it('inserts a place with location parsed from lat/lng strings', async () => {
    const result = await upsertNpsPlace(places, parks, {
      id: 'p-test',
      title: 'Old Faithful Overlook',
      parkCode: 'placetest',
      latitude: '44.46',
      longitude: '-110.83',
      amenities: ['Parking - Auto'],
      tags: ['scenic'],
    });
    expect(result?.title).toBe('Old Faithful Overlook');
    expect(result?.location?.lat).toBeCloseTo(44.46, 4);
    expect(result?.amenities).toEqual(['Parking - Auto']);
  });

  it('skips places whose park does not exist', async () => {
    const result = await upsertNpsPlace(places, parks, {
      id: 'p-test',
      title: 'Nowhere',
      parkCode: 'doesnotexist',
    });
    expect(result).toBeNull();
  });
});
