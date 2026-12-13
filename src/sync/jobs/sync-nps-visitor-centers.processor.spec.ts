import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkVisitorCenter } from '../../parks/entities/park-visitor-center.entity';
import { upsertNpsVisitorCenter } from './sync-nps-visitor-centers.processor';

describe('upsertNpsVisitorCenter (integration)', () => {
  let ds: DataSource;
  let visitorCenters: Repository<ParkVisitorCenter>;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park, ParkVisitorCenter],
      synchronize: false,
    });
    await ds.initialize();
    visitorCenters = ds.getRepository(ParkVisitorCenter);
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await visitorCenters.delete({ npsId: 'vc-test' });
    await parks.delete({ parkCode: 'vctest' });
    await parks.save(
      parks.create({
        parkCode: 'vctest',
        fullName: 'Visitor Center Test',
        states: [],
        isActive: true,
      }),
    );
  });

  it('inserts a visitor center with location parsed from lat/lng strings', async () => {
    const result = await upsertNpsVisitorCenter(visitorCenters, parks, {
      id: 'vc-test',
      name: 'Old Faithful Visitor Education Center',
      parkCode: 'vctest',
      latitude: '44.46',
      longitude: '-110.83',
      description: 'Main visitor center near Old Faithful.',
      directionsInfo: 'Follow signs from the parking lot.',
    });
    expect(result?.name).toBe('Old Faithful Visitor Education Center');
    expect(result?.location?.lat).toBeCloseTo(44.46, 4);
    expect(result?.directionsInfo).toBe('Follow signs from the parking lot.');
  });

  it('skips visitor centers whose park does not exist', async () => {
    const result = await upsertNpsVisitorCenter(visitorCenters, parks, {
      id: 'vc-test',
      name: 'Nowhere VC',
      parkCode: 'doesnotexist',
    });
    expect(result).toBeNull();
  });
});
