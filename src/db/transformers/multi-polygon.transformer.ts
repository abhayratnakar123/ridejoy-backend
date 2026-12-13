import { ValueTransformer } from 'typeorm';

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon';
  coordinates: number[][][][]; // array of polygons, each is array of rings, each ring is array of [lng,lat] points
}

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: number[][][];
}

export const multiPolygonTransformer: ValueTransformer = {
  to: (value: GeoJsonMultiPolygon | GeoJsonPolygon | null) => {
    if (value === null || value === undefined) return null;
    // Auto-promote Polygon → MultiPolygon (NPS data has both)
    if (value.type === 'Polygon') {
      return { type: 'MultiPolygon', coordinates: [value.coordinates] };
    }
    return value;
  },
  from: (value: string | GeoJsonMultiPolygon | null) => {
    if (value === null || value === undefined) return null;
    // pg driver returns parsed GeoJSON for geography columns when ST_AsGeoJSON is used,
    // but raw EWKB hex when SELECT'd directly. We support both.
    if (typeof value === 'object' && value.type === 'MultiPolygon') {
      return value;
    }
    // Fallback: return the raw value as-is (callers can use ST_AsGeoJSON in their queries
    // to force GeoJSON output if needed). We don't parse EWKB hex for MultiPolygon —
    // it's much more complex than Point and not commonly needed in JS.
    return value as GeoJsonMultiPolygon;
  },
};
