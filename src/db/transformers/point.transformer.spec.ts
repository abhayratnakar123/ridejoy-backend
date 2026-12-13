import { pointTransformer, LatLng } from './point.transformer';

describe('pointTransformer', () => {
  it('converts a LatLng to a GeoJSON Point object on write', () => {
    const out = pointTransformer.to({ lat: 44.42, lng: -110.58 });
    // TypeORM JSON.stringifies geography/geometry values after the transformer, so we
    // return a GeoJSON object that becomes valid PostGIS input once stringified.
    expect(out).toEqual({ type: 'Point', coordinates: [-110.58, 44.42] });
  });

  it('parses a PostGIS WKT hex string back to LatLng on read', () => {
    // Hex EWKB for SRID=4326;POINT(-110.58 44.42)
    const hex = '0101000020E610000085EB51B81EA55BC0F6285C8FC2354640';
    const out: LatLng = pointTransformer.from(hex);
    expect(out.lng).toBeCloseTo(-110.58, 4);
    expect(out.lat).toBeCloseTo(44.42, 4);
  });

  it('returns null for null input', () => {
    expect(pointTransformer.to(null)).toBeNull();
    expect(pointTransformer.from(null)).toBeNull();
  });
});
