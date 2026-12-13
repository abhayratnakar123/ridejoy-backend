import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from '../../parks/entities/park.entity';
import { ParkWebcam } from '../../parks/entities/park-webcam.entity';
import { upsertNpsWebcam } from './sync-nps-webcams.processor';

describe('upsertNpsWebcam (integration)', () => {
  let ds: DataSource;
  let webcams: Repository<ParkWebcam>;
  let parks: Repository<Park>;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [Park, ParkWebcam],
      synchronize: false,
    });
    await ds.initialize();
    webcams = ds.getRepository(ParkWebcam);
    parks = ds.getRepository(Park);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await webcams.delete({ npsId: 'wc-test' });
    await parks.delete({ parkCode: 'wctest' });
    await parks.save(
      parks.create({
        parkCode: 'wctest',
        fullName: 'Webcam Test',
        states: [],
        isActive: true,
      }),
    );
  });

  it('inserts a webcam and sets isStreaming=true when both flags present', async () => {
    const result = await upsertNpsWebcam(webcams, parks, {
      id: 'wc-test',
      title: 'Old Faithful Live Cam',
      parkCode: 'wctest',
      isStreaming: true,
      streamUrl: 'https://example.com/stream.m3u8',
      status: 'Active',
    });
    expect(result?.title).toBe('Old Faithful Live Cam');
    expect(result?.isStreaming).toBe(true);
    expect(result?.streamUrl).toBe('https://example.com/stream.m3u8');
  });

  it('sets isStreaming=false when streamUrl is missing', async () => {
    const result = await upsertNpsWebcam(webcams, parks, {
      id: 'wc-test',
      title: 'Static Cam',
      parkCode: 'wctest',
      isStreaming: true,
      streamUrl: undefined,
      status: 'Active',
    });
    expect(result?.isStreaming).toBe(false);
  });

  it('resolves parkCode from relatedParks when parkCode is absent', async () => {
    await webcams.delete({ npsId: 'wc-related' });
    const result = await upsertNpsWebcam(webcams, parks, {
      id: 'wc-related',
      title: 'Related Park Cam',
      relatedParks: [{ parkCode: 'wctest' }],
      status: 'Active',
    });
    expect(result?.title).toBe('Related Park Cam');
  });

  it('skips webcams with no resolvable parkCode', async () => {
    const result = await upsertNpsWebcam(webcams, parks, {
      id: 'wc-test',
      title: 'Orphan Cam',
    });
    expect(result).toBeNull();
  });
});
