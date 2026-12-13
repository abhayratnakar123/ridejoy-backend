import { DataSource, Repository } from 'typeorm';
import 'dotenv/config';
import { Park } from './park.entity';

describe('Park entity (integration)', () => {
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

  afterAll(async () => {
    await ds.destroy();
  });

  beforeEach(async () => {
    await repo.delete({ parkCode: 'test' });
  });

  it('round-trips a park with a PostGIS point', async () => {
    await repo.save({
      parkCode: 'test',
      fullName: 'Test Park',
      states: ['WY'],
      location: { lat: 44.42, lng: -110.58 },
    });
    const found = await repo.findOneByOrFail({ parkCode: 'test' });
    expect(found.fullName).toBe('Test Park');
    expect(found.location?.lat).toBeCloseTo(44.42, 4);
    expect(found.location?.lng).toBeCloseTo(-110.58, 4);
  });
});
