import 'dotenv/config';
import { DataSource, Repository } from 'typeorm';
import { Park } from './entities/park.entity';
import { ParkPhoto } from './entities/park-photo.entity';
import { ParkAlert } from './entities/park-alert.entity';
import { ParkCampground } from './entities/park-campground.entity';
import { ParkPlace } from './entities/park-place.entity';
import { ParkWaterFeature } from './entities/park-water-feature.entity';
import { ParkThingToDo } from './entities/park-thing-to-do.entity';
import { ParkVisitorCenter } from './entities/park-visitor-center.entity';
import { ParkWebcam } from './entities/park-webcam.entity';
import { ParkTrail } from './entities/park-trail.entity';
import { ParksService } from './parks.service';
import { OsrmClient } from '../sync/osm/osrm.client';
import { RoutePlannerService } from '../routing/route-planner.service';

const ALL_ENTITIES = [
  Park,
  ParkPhoto,
  ParkAlert,
  ParkCampground,
  ParkPlace,
  ParkWaterFeature,
  ParkThingToDo,
  ParkVisitorCenter,
  ParkWebcam,
  ParkTrail,
];

function buildService(ds: DataSource): ParksService {
  return new ParksService(
    ds.getRepository(Park),
    ds.getRepository(ParkPhoto),
    ds.getRepository(ParkAlert),
    ds.getRepository(ParkCampground),
    ds.getRepository(ParkPlace),
    ds.getRepository(ParkWaterFeature),
    ds.getRepository(ParkThingToDo),
    ds.getRepository(ParkVisitorCenter),
    ds.getRepository(ParkWebcam),
    ds.getRepository(ParkTrail),
    new RoutePlannerService(new OsrmClient()),
  );
}

describe('ParksService.list (integration)', () => {
  let ds: DataSource;
  let parks: Repository<Park>;
  let photos: Repository<ParkPhoto>;
  let service: ParksService;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: ALL_ENTITIES,
      synchronize: false,
    });
    await ds.initialize();
    parks = ds.getRepository(Park);
    photos = ds.getRepository(ParkPhoto);
    service = buildService(ds);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await parks.delete({ parkCode: 'tparkA' });
    await parks.delete({ parkCode: 'tparkB' });
    await parks.save([
      { parkCode: 'tparkA', fullName: 'Alpha', states: ['WY'], isActive: true },
      { parkCode: 'tparkB', fullName: 'Bravo', states: ['MT'], isActive: true },
    ]);
  });

  it('filters by state', async () => {
    const res = await service.list({ state: ['WY'], limit: 10 });
    expect(res.data.map((p) => p.parkCode)).toContain('tparkA');
    expect(res.data.map((p) => p.parkCode)).not.toContain('tparkB');
  });

  it('searches by q', async () => {
    const res = await service.list({ q: 'Alph', limit: 10 });
    expect(res.data.map((p) => p.parkCode)).toContain('tparkA');
  });

  it('respects limit and returns a next cursor when more results exist', async () => {
    const res = await service.list({ limit: 1 });
    expect(res.data).toHaveLength(1);
    expect(res.next_cursor).toBeTruthy();
  });

  it('includes the first photo for parks that have photos', async () => {
    const park = await parks.findOneOrFail({ where: { parkCode: 'tparkA' } });
    // Insert two photos; sort_order 1 should be returned (lowest)
    await photos.delete({ parkId: park.id });
    await photos.save([
      {
        parkId: park.id,
        npsSourceUrl: 'https://example.com/photo-second.jpg',
        sortOrder: 2,
      },
      {
        parkId: park.id,
        npsSourceUrl: 'https://example.com/photo-first.jpg',
        sortOrder: 1,
      },
    ]);

    // Use q to match both test parks; state filter would exclude tparkB
    const res = await service.list({ q: 'lpha', limit: 10 });
    const row = res.data.find((p) => p.parkCode === 'tparkA');
    expect(row).toBeDefined();
    const rowPhotos = (row as any).photos as ParkPhoto[];
    expect(rowPhotos).toHaveLength(1);
    expect(rowPhotos[0].npsSourceUrl).toBe(
      'https://example.com/photo-first.jpg',
    );

    // A park with no photos (fetch it directly via a separate call)
    const resB = await service.list({ q: 'ravo', limit: 10 });
    const bravo = resB.data.find((p) => p.parkCode === 'tparkB');
    expect(bravo).toBeDefined();
    expect((bravo as any).photos).toEqual([]);

    // Cleanup
    await photos.delete({ parkId: park.id });
  });
});

describe('ParksService.detail (alerts + campgrounds_summary integration)', () => {
  let ds: DataSource;
  let parks: Repository<Park>;
  let alerts: Repository<ParkAlert>;
  let campgrounds: Repository<ParkCampground>;
  let service: ParksService;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: ALL_ENTITIES,
      synchronize: false,
    });
    await ds.initialize();
    parks = ds.getRepository(Park);
    alerts = ds.getRepository(ParkAlert);
    campgrounds = ds.getRepository(ParkCampground);
    service = buildService(ds);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    await alerts.delete({ npsId: 'a-test' });
    await campgrounds.delete({ npsId: 'c-test' });
    await parks.delete({ parkCode: 'detailtest' });
    const saved = await parks.save({
      parkCode: 'detailtest',
      fullName: 'Detail Test',
      states: ['XX'],
      isActive: true,
    });
    await alerts.save({
      parkId: saved.id,
      npsId: 'a-test',
      title: 'Closure',
      category: 'Park Closure',
      isActive: true,
    });
    await campgrounds.save({
      parkId: saved.id,
      npsId: 'c-test',
      name: 'CG One',
      totalSites: 50,
      horseSites: 8,
      isActive: true,
    });
  });

  it('detail includes active alerts', async () => {
    const result = await service.detail('detailtest');
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0].title).toBe('Closure');
  });

  it('detail includes campgrounds_summary with horse-site total', async () => {
    const result = await service.detail('detailtest');
    expect(result.campgrounds_summary.count).toBe(1);
    expect(result.campgrounds_summary.total_horse_sites).toBe(8);
  });

  it('listCampgrounds returns active campgrounds ordered by name', async () => {
    const list = await service.listCampgrounds('detailtest');
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('CG One');
    expect(list[0].horseSites).toBe(8);
  });
});

describe('ParksService.list* (P3 endpoints, integration)', () => {
  let ds: DataSource;
  let parks: Repository<Park>;
  let trails: Repository<ParkTrail>;
  let places: Repository<ParkPlace>;
  let waterFeatures: Repository<ParkWaterFeature>;
  let thingsToDo: Repository<ParkThingToDo>;
  let visitorCenters: Repository<ParkVisitorCenter>;
  let webcams: Repository<ParkWebcam>;
  let service: ParksService;
  let testPark: Park;

  const PARK_CODE = 'p3test';

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: ALL_ENTITIES,
      synchronize: false,
    });
    await ds.initialize();
    parks = ds.getRepository(Park);
    trails = ds.getRepository(ParkTrail);
    places = ds.getRepository(ParkPlace);
    waterFeatures = ds.getRepository(ParkWaterFeature);
    thingsToDo = ds.getRepository(ParkThingToDo);
    visitorCenters = ds.getRepository(ParkVisitorCenter);
    webcams = ds.getRepository(ParkWebcam);
    service = buildService(ds);
  });

  afterAll(() => ds.destroy());

  beforeEach(async () => {
    // Clean up dependent rows first, then the park
    await trails.delete({
      parkId:
        (await parks.findOne({ where: { parkCode: PARK_CODE } }))?.id ??
        '00000000-0000-0000-0000-000000000000',
    });
    await places.delete({
      parkId:
        (await parks.findOne({ where: { parkCode: PARK_CODE } }))?.id ??
        '00000000-0000-0000-0000-000000000000',
    });
    await waterFeatures.delete({
      parkId:
        (await parks.findOne({ where: { parkCode: PARK_CODE } }))?.id ??
        '00000000-0000-0000-0000-000000000000',
    });
    await thingsToDo.delete({
      parkId:
        (await parks.findOne({ where: { parkCode: PARK_CODE } }))?.id ??
        '00000000-0000-0000-0000-000000000000',
    });
    await visitorCenters.delete({
      parkId:
        (await parks.findOne({ where: { parkCode: PARK_CODE } }))?.id ??
        '00000000-0000-0000-0000-000000000000',
    });
    await webcams.delete({
      parkId:
        (await parks.findOne({ where: { parkCode: PARK_CODE } }))?.id ??
        '00000000-0000-0000-0000-000000000000',
    });
    await parks.delete({ parkCode: PARK_CODE });
    testPark = await parks.save({
      parkCode: PARK_CODE,
      fullName: 'P3 Test Park',
      states: ['XX'],
      isActive: true,
    });
  });

  it('listTrails returns active trails sorted by length', async () => {
    await trails.save([
      {
        parkId: testPark.id,
        osmId: 'osm-t1',
        name: 'Short Trail',
        lengthMeters: 500,
        horseFriendly: false,
        isActive: true,
      },
      {
        parkId: testPark.id,
        osmId: 'osm-t2',
        name: 'Long Trail',
        lengthMeters: 2000,
        horseFriendly: true,
        isActive: true,
      },
    ]);
    const result = await service.listTrails(PARK_CODE);
    expect(result).toHaveLength(2);
    // Sorted DESC by length_meters
    expect(result[0].lengthMeters).toBe(2000);
    expect(result[1].lengthMeters).toBe(500);
  });

  it('listTrails with horseOnly=true filters to horse-friendly', async () => {
    await trails.save([
      {
        parkId: testPark.id,
        osmId: 'osm-h1',
        name: 'Horse Trail',
        lengthMeters: 1000,
        horseFriendly: true,
        isActive: true,
      },
      {
        parkId: testPark.id,
        osmId: 'osm-h2',
        name: 'No Horse Trail',
        lengthMeters: 800,
        horseFriendly: false,
        isActive: true,
      },
    ]);
    const result = await service.listTrails(PARK_CODE, { horseOnly: true });
    expect(result).toHaveLength(1);
    expect(result[0].horseFriendly).toBe(true);
    expect(result[0].name).toBe('Horse Trail');
  });

  it('listPoisAndWater merges places and water features with kind discriminator', async () => {
    await places.save({
      parkId: testPark.id,
      npsId: 'nps-place-1',
      title: 'Test POI',
      amenities: [],
      tags: [],
      isActive: true,
    });
    await waterFeatures.save({
      parkId: testPark.id,
      osmId: 'osm-wf-1',
      name: 'Test Lake',
      featureType: 'lake',
      isActive: true,
    });
    const result = await service.listPoisAndWater(PARK_CODE);
    expect(result).toHaveLength(2);
    const kinds = result.map((r) => r.kind);
    expect(kinds).toContain('poi');
    expect(kinds).toContain('water');
    const poi = result.find((r) => r.kind === 'poi');
    expect((poi?.data as any).title).toBe('Test POI');
    const water = result.find((r) => r.kind === 'water');
    expect((water?.data as any).name).toBe('Test Lake');
  });

  it('listThingsToDo / listVisitorCenters / listWebcams return their respective rows', async () => {
    await thingsToDo.save({
      parkId: testPark.id,
      npsId: 'nps-ttd-1',
      title: 'Go Hiking',
      isActive: true,
    });
    await visitorCenters.save({
      parkId: testPark.id,
      npsId: 'nps-vc-1',
      name: 'Main Visitor Center',
      isActive: true,
    });
    await webcams.save({
      parkId: testPark.id,
      npsId: 'nps-wc-1',
      title: 'Summit Cam',
      isActive: true,
    });

    const [ttdResult, vcResult, wcResult] = await Promise.all([
      service.listThingsToDo(PARK_CODE),
      service.listVisitorCenters(PARK_CODE),
      service.listWebcams(PARK_CODE),
    ]);

    expect(ttdResult).toHaveLength(1);
    expect(ttdResult[0].title).toBe('Go Hiking');

    expect(vcResult).toHaveLength(1);
    expect(vcResult[0].name).toBe('Main Visitor Center');

    expect(wcResult).toHaveLength(1);
    expect(wcResult[0].title).toBe('Summit Cam');
  });

  it('detail includes trail_summary and boundary', async () => {
    await trails.save({
      parkId: testPark.id,
      osmId: 'osm-detail-t1',
      name: 'Detail Trail',
      lengthMeters: 1609,
      horseFriendly: true,
      isActive: true,
    });
    const result = await service.detail(PARK_CODE);
    expect(result.trail_summary.count).toBe(1);
    expect(result.trail_summary.horse_friendly_count).toBe(1);
    expect(result.trail_summary.total_miles).toBeCloseTo(1, 0);
    // boundary is null since we saved the park without one
    expect(result.boundary).toBeNull();
  });
});

describe('ParksService.list geo distance filter (integration)', () => {
  let ds: DataSource;
  let service: ParksService;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: ALL_ENTITIES,
      synchronize: false,
    });
    await ds.initialize();
    service = buildService(ds);
  });

  afterAll(() => ds.destroy());

  it('filters by near_lat + near_lng + radius and returns distance_miles', async () => {
    // Requires seeded NPS parks data. Skip gracefully if the parks table is empty
    // (e.g., when running against a freshly migrated DB before `npm run sync:parks`).
    const parksWithGeometry = await ds.query<[{ count: string }]>(
      `SELECT COUNT(*)::text AS count FROM parks WHERE location IS NOT NULL`,
    );
    // Real NPS sync produces hundreds of parks. Skip when running against test
    // fixtures or partially-seeded DBs (fewer than 50 parks with geometry).
    if (parseInt(parksWithGeometry[0].count, 10) < 50) {
      console.warn(
        '[parks.service.spec] skipping geo distance test — no parks with geometry seeded. Run `npm run sync:parks` to populate.',
      );
      return;
    }
    // Denver is at 39.7392, -104.9903.
    // Rocky Mountain NP (romo) is ~65 miles NW of Denver — should be within 100 miles.
    const res = await service.list({
      near_lat: 39.7392,
      near_lng: -104.9903,
      radius: 100,
      sort: 'distance',
      limit: 10,
    });
    // At least one real park should be within 100 miles of Denver
    expect(res.data.length).toBeGreaterThan(0);
    // Every result must carry a numeric distance_miles
    for (const park of res.data) {
      expect(typeof (park as any).distance_miles).toBe('number');
      expect((park as any).distance_miles).toBeGreaterThanOrEqual(0);
      expect((park as any).distance_miles).toBeLessThanOrEqual(100);
    }
    // When sorted by distance the first entry should be the closest
    if (res.data.length > 1) {
      expect((res.data[0] as any).distance_miles).toBeLessThanOrEqual(
        (res.data[1] as any).distance_miles,
      );
    }
  }, 15_000);

  it('returns no distance_miles when near_lat/near_lng are absent', async () => {
    const res = await service.list({ limit: 5 });
    expect(res.data.length).toBeGreaterThan(0);
    for (const park of res.data) {
      expect((park as any).distance_miles).toBeUndefined();
    }
  });
});

describe('ParksService.routeDiscovery (live OSRM + DB)', () => {
  // Uses the SAME data source + service constructed in the parent describe.
  // No special setup beyond what already exists.
  let ds: DataSource;
  let service: ParksService;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: ALL_ENTITIES,
      synchronize: false,
    });
    await ds.initialize();
    service = buildService(ds);
  });

  afterAll(() => ds.destroy());

  it('returns a route + parks within the buffer for Denver -> Salt Lake City', async () => {
    // Requires seeded NPS parks data. Skip gracefully if empty.
    const parksWithGeometry = await ds.query<[{ count: string }]>(
      `SELECT COUNT(*)::text AS count FROM parks WHERE location IS NOT NULL`,
    );
    // Real NPS sync produces hundreds of parks. Skip when running against test
    // fixtures or partially-seeded DBs (fewer than 50 parks with geometry).
    if (parseInt(parksWithGeometry[0].count, 10) < 50) {
      console.warn(
        '[parks.service.spec] skipping route discovery test — no parks with geometry seeded. Run `npm run sync:parks` to populate.',
      );
      return;
    }
    const result = await service.routeDiscovery({
      from: { lat: 39.7392, lng: -104.9903 }, // Denver
      to: { lat: 40.7608, lng: -111.891 }, // Salt Lake City
      buffer_miles: 50,
    });
    expect(result.route.type).toBe('LineString');
    expect(result.distance_miles).toBeGreaterThan(400);
    expect(result.distance_miles).toBeLessThan(700);
    expect(Array.isArray(result.parks)).toBe(true);
    // At least one park should be within 50 miles of I-70 between Denver and SLC.
    expect(result.parks.length).toBeGreaterThan(0);
    // Each park is ordered by route_position ascending.
    for (let i = 1; i < result.parks.length; i++) {
      expect(result.parks[i].route_position).toBeGreaterThanOrEqual(
        result.parks[i - 1].route_position,
      );
    }
  }, 30_000);
});
