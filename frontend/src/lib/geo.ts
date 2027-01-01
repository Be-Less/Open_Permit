import type { Geometry } from '../api/types';

/** Leaflet wants [latitude, longitude]; GeoJSON stores [longitude, latitude]. */
export type LatLng = [number, number];

/** Budhanilkantha, north of Kathmandu: where the map opens. */
export const DEFAULT_CENTER: LatLng = [27.77, 85.363];

const toLatLng = ([lon, lat]: number[]): LatLng => [lat, lon];

/** Every line or ring of a geometry as a list of map points. */
export function geometryPaths(geometry: Geometry): { kind: 'line' | 'area' | 'point'; points: LatLng[] }[] {
  const c = geometry.coordinates as never;
  switch (geometry.type) {
    case 'Point':
      return [{ kind: 'point', points: [toLatLng(c)] }];
    case 'MultiPoint':
      return (c as number[][]).map((p) => ({ kind: 'point' as const, points: [toLatLng(p)] }));
    case 'LineString':
      return [{ kind: 'line', points: (c as number[][]).map(toLatLng) }];
    case 'MultiLineString':
      return (c as number[][][]).map((l) => ({ kind: 'line' as const, points: l.map(toLatLng) }));
    case 'Polygon':
      return [{ kind: 'area', points: (c as number[][][])[0].map(toLatLng) }];
    case 'MultiPolygon':
      return (c as number[][][][]).map((p) => ({ kind: 'area' as const, points: p[0].map(toLatLng) }));
    case 'GeometryCollection':
      return ((geometry as unknown as { geometries: Geometry[] }).geometries ?? []).flatMap(geometryPaths);
    default:
      return [];
  }
}

/** A representative point to put a marker on (first point of the geometry). */
export function markerPoint(geometry: Geometry): LatLng | null {
  return geometryPaths(geometry)[0]?.points[0] ?? null;
}

/** A clicked route as GeoJSON, with ~1 cm precision. */
export function lineFromPoints(points: LatLng[]) {
  return {
    type: 'LineString' as const,
    coordinates: points.map(([lat, lon]) => [round7(lon), round7(lat)] as [number, number]),
  };
}

const round7 = (value: number) => Math.round(value * 1e7) / 1e7;

/** Approximate length of a clicked route in metres (for the live read-out). */
export function routeLengthMeters(points: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversine(points[i - 1], points[i]);
  }
  return total;
}

function haversine([lat1, lon1]: LatLng, [lat2, lon2]: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}
