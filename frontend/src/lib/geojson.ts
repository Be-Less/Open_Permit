import type { Geometry } from '../api/types';

/**
 * Turns an uploaded boundary file into one Polygon or MultiPolygon. Accepts
 * a bare geometry, a Feature, or a FeatureCollection (as exported by
 * OpenStreetMap or GIS tools); several polygons are merged into a
 * MultiPolygon. Throws a plain-language error for anything else.
 */
export function extractArea(input: unknown): Geometry {
  const polygons: unknown[][] = [];

  const collect = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const obj = value as { type?: string; coordinates?: unknown; geometry?: unknown; features?: unknown[]; geometries?: unknown[] };
    switch (obj.type) {
      case 'FeatureCollection':
        (obj.features ?? []).forEach(collect);
        break;
      case 'Feature':
        collect(obj.geometry);
        break;
      case 'GeometryCollection':
        (obj.geometries ?? []).forEach(collect);
        break;
      case 'Polygon':
        polygons.push(obj.coordinates as unknown[]);
        break;
      case 'MultiPolygon':
        polygons.push(...(obj.coordinates as unknown[][]));
        break;
    }
  };
  collect(input);

  if (polygons.length === 0) {
    throw new Error('The file does not contain a boundary (a GeoJSON Polygon or MultiPolygon).');
  }
  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons };
}
