/** Axis-aligned bounding box in WGS 84 degrees. */
export interface Bbox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

/**
 * Parses "minLon,minLat,maxLon,maxLat". Returns null unless all four are
 * finite numbers within WGS 84 ranges and min < max on both axes.
 */
export function parseBbox(value: string): Bbox | null {
  const parts = value.split(',').map((part) => part.trim());
  if (parts.length !== 4 || parts.some((part) => part === '')) return null;

  const [minLon, minLat, maxLon, maxLat] = parts.map(Number);
  const valid =
    [minLon, minLat, maxLon, maxLat].every(Number.isFinite) &&
    minLon >= -180 &&
    maxLon <= 180 &&
    minLat >= -90 &&
    maxLat <= 90 &&
    minLon < maxLon &&
    minLat < maxLat;

  return valid ? { minLon, minLat, maxLon, maxLat } : null;
}
