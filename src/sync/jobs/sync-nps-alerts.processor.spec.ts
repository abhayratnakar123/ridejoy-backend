import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkAlert } from '../../parks/entities/park-alert.entity';
import { upsertNpsAlert } from './sync-nps-alerts.processor';

describe('upsertNpsAlert (integration)', () => {
  let ds: DataSource;
  let alerts: Repository<ParkAlert>;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park, ParkAlert],
      synchronize: false,
    });
    await ds.initialize();
    alerts = ds.getRepository(ParkAlert);
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await alerts.delete({ npsId: 'alert-test' });
    await parks.delete({ parkCode: 'alerttest' });
    await parks.save(
      parks.create({
        parkCode: 'alerttest',
        fullName: 'Alert Test',
        states: [],
        isActive: true,
      }),
    );
  });

  it('inserts a new alert with the right park FK', async () => {
    const result = await upsertNpsAlert(alerts, parks, {
      id: 'alert-test',
      title: 'Trail closed',
      parkCode: 'alerttest',
      description: 'Bear activity',
      category: 'Caution',
    });
    expect(result).not.toBeNull();
    expect(result?.title).toBe('Trail closed');
    expect(result?.category).toBe('Caution');
  });

  it('skips alerts whose park does not exist', async () => {
    const result = await upsertNpsAlert(alerts, parks, {
      id: 'alert-test',
      title: 'X',
      parkCode: 'doesnotexist',
    });
    expect(result).toBeNull();
  });
});
