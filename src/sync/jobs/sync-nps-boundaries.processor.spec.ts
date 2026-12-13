import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import {
  applyBoundary,
  normalizeBoundary,
} from './sync-nps-boundaries.processor';

describe('sync-nps-boundaries', () => {
  let ds: DataSource;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park],
      synchronize: false,
    });
    await ds.initialize();
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await parks.delete({ parkCode: 'btest' });
    await parks.save({
      parkCode: 'btest',
      fullName: 'Boundary Test',
      states: [],
      isActive: true,
    });
  });

  it('normalizeBoundary promotes Polygon to MultiPolygon', () => {
    const out = normalizeBoundary({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ],
    });
    expect(out?.type).toBe('MultiPolygon');
    expect(out?.coordinates as number[][][][]).toHaveLength(1);
  });

  it('applyBoundary updates parks.boundary on the matching park', async () => {
    const ok = await applyBoundary(parks, {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
      properties: { UNIT_CODE: 'BTEST', UNIT_NAME: 'Boundary Test' },
    });
    expect(ok).toBe(true);
    const updated = await parks.findOneByOrFail({ parkCode: 'btest' });
    expect(updated.boundary?.type).toBe('MultiPolygon');
  });

  it('applyBoundary returns false when park does not exist', async () => {
    const ok = await applyBoundary(parks, {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[0, 0]]] },
      properties: { UNIT_CODE: 'NOSUCH' },
    });
    expect(ok).toBe(false);
  });
});
