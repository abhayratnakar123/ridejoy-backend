import type { OverpassElement } from './overpass.client';
import { fairgroundSlug, normalizeFairgroundName, pickFairgrounds } from './fairground-helpers';

const node = (id: number, name: string, lat: number, lon: number, tags: Record<string, string> = {}): OverpassElement => ({
  type: 'node',
  id,
  lat,
  lon,
  tags: { name, ...tags },
});

const way = (id: number, name: string, lat: number, lon: number, tags: Record<string, string> = {}): OverpassElement => ({
  type: 'way',
  id,
  center: { lat, lon },
  tags: { name, ...tags },
});

describe('pickFairgrounds', () => {
  it('drops roads, barns and lots that only share the name', () => {
    const picked = pickFairgrounds([
      way(1, 'Fairgrounds Road', 43.1, -89.4, { highway: 'residential' }),
      way(2, 'Dane County Fairgrounds', 43.05, -89.37, { leisure: 'park' }),
      way(3, 'Exhibition Hall Fairgrounds', 43.2, -89.9, { building: 'yes' }),
    ]);
    expect(picked.map((p) => p.osmId)).toEqual(['way/2']);
  });

  it('merges a point and an outline of the same fairground, keeping the outline', () => {
    const picked = pickFairgrounds([
      node(10, 'Brown County Fair Grounds', 44.45, -88.06, { 'addr:city': 'De Pere' }),
      way(11, 'Brown County Fairgrounds', 44.451, -88.061, { leisure: 'park', website: 'browncountyfair.com' }),
    ]);
    expect(picked).toHaveLength(1);
    expect(picked[0]!.osmId).toBe('way/11');
    // Borrowed from the point it absorbed.
    expect(picked[0]!.city).toBe('De Pere');
    expect(picked[0]!.websiteUrl).toBe('https://browncountyfair.com');
  });

  it('keeps fairgrounds that are far apart even with similar names', () => {
    const picked = pickFairgrounds([
      way(20, 'Green County Fairgrounds', 42.6, -89.6, { leisure: 'park' }),
      way(21, 'Grant County Fairgrounds', 42.85, -90.7, { leisure: 'park' }),
    ]);
    expect(picked).toHaveLength(2);
  });

  it('prefers the element tagged as a fairground', () => {
    const picked = pickFairgrounds([
      way(30, 'Rock County Fairgrounds', 42.68, -89.02, { leisure: 'park' }),
      way(31, 'Rock County Fairgrounds', 42.681, -89.021, { leisure: 'fairground' }),
    ]);
    expect(picked.map((p) => p.osmId)).toEqual(['way/31']);
  });

  it('skips elements without a name or a position', () => {
    expect(pickFairgrounds([{ type: 'way', id: 40, tags: { name: 'No Center Fairgrounds' } }])).toEqual([]);
    expect(pickFairgrounds([{ type: 'node', id: 41, lat: 1, lon: 1, tags: {} }])).toEqual([]);
  });
});

describe('normalizeFairgroundName', () => {
  it('treats "Fair Grounds" and "Fairgrounds" as one', () => {
    expect(normalizeFairgroundName('Iowa County Fair Grounds')).toBe(normalizeFairgroundName('Iowa County Fairgrounds'));
  });
});

describe('fairgroundSlug', () => {
  it('adds the state so county names repeat safely across states', () => {
    expect(fairgroundSlug('Brown County Fairgrounds', 'WI')).toBe('brown-county-fairgrounds-wi');
  });
});
