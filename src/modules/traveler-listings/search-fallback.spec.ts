import { isBareName, misspeltStateCode, pickNearest } from './search-fallback';

describe('misspeltStateCode', () => {
  it.each([
    ['Virgina', 'VA'],
    ['virgina', 'VA'],
    ['pensylvania', 'PA'],
    ['Tenessee', 'TN'],
    ['Kentuky', 'KY'],
  ])('%s → %s', (q, code) => expect(misspeltStateCode(q)).toBe(code));

  it.each([
    'Virginia',
    'Ocala',
    'north',
    'hager',
    'sidney',
    'Wickenburg',
    'Texas',
  ])('leaves %s alone', (q) => expect(misspeltStateCode(q)).toBeNull());
});

describe('isBareName', () => {
  it('treats a town with no state as bare', () => {
    expect(isBareName('York')).toBe(true);
    expect(isBareName('Kansas City')).toBe(true);
  });
  it('respects a typed state', () => {
    expect(isBareName('York, NE')).toBe(false);
    expect(isBareName('York PA')).toBe(false);
    expect(isBareName('York Nebraska')).toBe(false);
  });
});

describe('pickNearest', () => {
  const town = (state: string, lat: number, lng: number, kind: string) => ({
    geometry: { coordinates: [lng, lat] as [number, number] },
    properties: { name: 'X', state, osm_key: 'place', osm_value: kind },
  });
  const yorkPa = { latitude: 39.96, longitude: -76.73 };

  it('takes the town of that name near the rider', () => {
    const r = pickNearest(
      [
        town('Nebraska', 40.87, -97.6, 'city'),
        town('Pennsylvania', 39.96, -76.73, 'city'),
      ],
      yorkPa,
    );
    expect(r?.properties?.state).toBe('Pennsylvania');
  });

  it('prefers a real city over a nearby hamlet', () => {
    const r = pickNearest(
      [
        town('Maryland', 39.52, -76.62, 'hamlet'),
        town('Arizona', 33.45, -112.07, 'city'),
      ],
      yorkPa,
    );
    expect(r?.properties?.state).toBe('Arizona');
  });
});
