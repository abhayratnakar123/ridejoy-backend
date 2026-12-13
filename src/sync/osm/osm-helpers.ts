import type { OverpassWay } from './overpass.client';

export interface TrailGeoJson {
  type: 'LineString';
  coordinates: [number, number][]; // [lng, lat][]
}

export function wayToLineString(way: OverpassWay): TrailGeoJson | null {
  if (!way.geometry || way.geometry.length < 2) return null;
  return {
    type: 'LineString',
    coordinates: way.geometry.map((n) => [n.lon, n.lat] as [number, number]),
  };
}

export interface ParsedTrailTags {
  name: string | null;
  surface: string | null;
  difficulty: string | null;
  horseFriendly: boolean;
  bicycleAllowed: boolean;
  footAllowed: boolean;
}

export function parseTrailTags(way: OverpassWay): ParsedTrailTags {
  const t = way.tags ?? {};
  return {
    name: t.name ?? null,
    surface: t.surface ?? null,
    difficulty: t.sac_scale ?? null,
    horseFriendly:
      ['yes', 'designated', 'permissive'].includes(t.horse ?? '') ||
      t.highway === 'bridleway',
    bicycleAllowed: ['yes', 'designated', 'permissive'].includes(
      t.bicycle ?? '',
    ),
    footAllowed: t.foot !== 'no',
  };
}

// Compute a park's MBR (minimum bounding rectangle) from its boundary GeoJSON
// MultiPolygon. Returns [south, west, north, east] in degrees.
export function boundaryMbr(
  boundary: { coordinates: number[][][][] } | null | undefined,
): [number, number, number, number] | null {
  if (!boundary?.coordinates) return null;
  let south = 90,
    west = 180,
    north = -90,
    east = -180;
  for (const polygon of boundary.coordinates) {
    for (const ring of polygon) {
      for (const [lng, lat] of ring) {
        if (lat < south) south = lat;
        if (lat > north) north = lat;
        if (lng < west) west = lng;
        if (lng > east) east = lng;
      }
    }
  }
  if (south === 90) return null;
  return [south, west, north, east];
}

// Compute one MBR (bounding box) per polygon ring set in a MultiPolygon.
// Each entry is [south, west, north, east] in degrees.
// Returns [] for null/empty input.
export function polygonMbrs(
  boundary: { coordinates: number[][][][] } | null | undefined,
): Array<[number, number, number, number]> {
  if (!boundary?.coordinates) return [];
  const out: Array<[number, number, number, number]> = [];
  for (const polygon of boundary.coordinates) {
    let south = 90,
      west = 180,
      north = -90,
      east = -180;
    let any = false;
    for (const ring of polygon) {
      for (const [lng, lat] of ring) {
        any = true;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
        if (lng < west) west = lng;
        if (lng > east) east = lng;
      }
    }
    if (any) out.push([south, west, north, east]);
  }
  return out;
}
