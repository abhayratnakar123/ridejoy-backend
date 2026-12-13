import {
  multiPolygonTransformer,
  GeoJsonMultiPolygon,
} from './multi-polygon.transformer';

describe('multiPolygonTransformer', () => {
  it('passes through a MultiPolygon GeoJSON unchanged on write', () => {
    const mp: GeoJsonMultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      ],
    };
    expect(multiPolygonTransformer.to(mp)).toEqual(mp);
  });

  it('promotes a Polygon to MultiPolygon on write', () => {
    const out = multiPolygonTransformer.to({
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
    expect(out).toEqual({
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      ],
    });
  });

  it('returns null for null', () => {
    expect(multiPolygonTransformer.to(null)).toBeNull();
    expect(multiPolygonTransformer.from(null)).toBeNull();
  });

  it('passes through a parsed GeoJSON MultiPolygon on read', () => {
    const mp: GeoJsonMultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [[[[0, 0]]]],
    };
    expect(multiPolygonTransformer.from(mp)).toEqual(mp);
  });
});
