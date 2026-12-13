import {
  boundaryMbr,
  parseTrailTags,
  polygonMbrs,
  wayToLineString,
} from '../osm/osm-helpers';

describe('osm-helpers', () => {
  it('wayToLineString converts geometry array to GeoJSON LineString', () => {
    const line = wayToLineString({
      type: 'way',
      id: 123,
      nodes: [],
      geometry: [
        { lat: 44.42, lon: -110.58 },
        { lat: 44.43, lon: -110.57 },
      ],
    });
    expect(line?.type).toBe('LineString');
    expect(line?.coordinates).toEqual([
      [-110.58, 44.42],
      [-110.57, 44.43],
    ]);
  });

  it('parseTrailTags maps horse=designated to horseFriendly=true', () => {
    const tags = parseTrailTags({
      type: 'way',
      id: 1,
      nodes: [],
      tags: {
        horse: 'designated',
        surface: 'dirt',
        sac_scale: 'mountain_hiking',
      },
    });
    expect(tags.horseFriendly).toBe(true);
    expect(tags.surface).toBe('dirt');
    expect(tags.difficulty).toBe('mountain_hiking');
  });

  it('parseTrailTags maps highway=bridleway to horseFriendly=true even without horse tag', () => {
    const tags = parseTrailTags({
      type: 'way',
      id: 1,
      nodes: [],
      tags: { highway: 'bridleway' },
    });
    expect(tags.horseFriendly).toBe(true);
  });

  it('boundaryMbr computes [south,west,north,east] from a MultiPolygon', () => {
    const mbr = boundaryMbr({
      coordinates: [
        [
          [
            [0, 10],
            [5, 10],
            [5, 20],
            [0, 20],
            [0, 10],
          ],
        ],
      ],
    });
    expect(mbr).toEqual([10, 0, 20, 5]);
  });

  it('polygonMbrs returns one bbox per polygon in a MultiPolygon', () => {
    const out = polygonMbrs({
      coordinates: [
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ], // unit square at origin
        [
          [
            [10, 10],
            [11, 10],
            [11, 11],
            [10, 11],
            [10, 10],
          ],
        ], // unit square at (10,10)
      ],
    });
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual([0, 0, 1, 1]);
    expect(out[1]).toEqual([10, 10, 11, 11]);
  });
});
