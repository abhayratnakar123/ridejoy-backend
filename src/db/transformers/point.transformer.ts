import { ValueTransformer } from 'typeorm';

export interface LatLng {
  lat: number;
  lng: number;
}

interface GeoJsonPoint {
  type: 'Point';
  coordinates: [number, number];
}

function parseHexEwkbPoint(hex: string): LatLng {
  // EWKB format: byte-order(1) + type(4) + srid(4) + x(8) + y(8) bytes
  // We assume little-endian (0x01) and SRID=4326. Skip first 9 bytes (18 hex chars).
  const buf = Buffer.from(hex, 'hex');
  const lng = buf.readDoubleLE(9);
  const lat = buf.readDoubleLE(17);
  return { lat, lng };
}

export const pointTransformer: ValueTransformer = {
  to: (value: LatLng | null) => {
    if (value === null || value === undefined) return null;
    // TypeORM JSON-stringifies geography/geometry values after the transformer runs,
    // so we return a GeoJSON object — TypeORM will produce {"type":"Point","coordinates":[lng,lat]}
    // which PostGIS accepts natively.
    return { type: 'Point', coordinates: [value.lng, value.lat] };
  },
  from: (value: string | GeoJsonPoint | null) => {
    if (value === null || value === undefined) return null;
    // When reading back, the pg driver may return a parsed GeoJSON object (for geography columns)
    // or a hex-encoded EWKB string (for geometry columns). Handle both.
    if (typeof value === 'object' && value.type === 'Point') {
      const [lng, lat] = value.coordinates;
      return { lat, lng };
    }
    return parseHexEwkbPoint(value as string);
  },
};
