import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * GeoJSON geometry types a permit work site may use: a trench or cable run
 * (LineString) or an excavation area (Polygon), or several of either.
 * Points are rejected: work on a road always has extent.
 */
export const WORK_GEOMETRY_TYPES = [
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
] as const;
export type WorkGeometryType = (typeof WORK_GEOMETRY_TYPES)[number];

type Position = [number, number];

export type WorkGeometry =
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'MultiLineString'; coordinates: Position[][] }
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };

/** Upper bound on vertices per geometry, to keep requests and queries bounded. */
export const MAX_VERTICES_PER_GEOMETRY = 5000;

/**
 * Structural validation of GeoJSON input (RFC 7946): shape, coordinate
 * ranges, minimum sizes and closed rings. Geometric validity (e.g.
 * self-intersection) is checked by PostGIS afterwards.
 * Returns a list of problems; empty means structurally valid.
 */
export interface GeometryRules {
  types: readonly WorkGeometryType[];
  maxVertices: number;
}

const WORK_SITE_RULES: GeometryRules = {
  types: WORK_GEOMETRY_TYPES,
  maxVertices: MAX_VERTICES_PER_GEOMETRY,
};

/** Administrative boundaries: areas only, and far more detailed than work sites. */
export const BOUNDARY_RULES: GeometryRules = {
  types: ['Polygon', 'MultiPolygon'],
  maxVertices: 100_000,
};

export function validateWorkGeometry(
  value: unknown,
  rules: GeometryRules = WORK_SITE_RULES,
): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return ['geometry must be a GeoJSON geometry object'];
  }
  const { type, coordinates } = value as {
    type?: unknown;
    coordinates?: unknown;
  };

  if (!rules.types.includes(type as WorkGeometryType)) {
    return [`geometry type must be one of ${rules.types.join(', ')}`];
  }

  const problems: string[] = [];
  let vertices = 0;

  const position = (p: unknown, path: string): boolean => {
    if (!Array.isArray(p) || p.length !== 2) {
      problems.push(`${path} must be a [longitude, latitude] pair`);
      return false;
    }
    const [lon, lat] = p as unknown[];
    if (
      typeof lon !== 'number' ||
      typeof lat !== 'number' ||
      !Number.isFinite(lon) ||
      !Number.isFinite(lat)
    ) {
      problems.push(`${path} must contain finite numbers`);
      return false;
    }
    if (lon < -180 || lon > 180)
      problems.push(`${path}: longitude ${lon} is outside -180..180`);
    if (lat < -90 || lat > 90)
      problems.push(`${path}: latitude ${lat} is outside -90..90`);
    vertices++;
    return true;
  };

  const line = (l: unknown, path: string) => {
    if (!Array.isArray(l) || l.length < 2) {
      problems.push(`${path} must have at least 2 positions`);
      return;
    }
    l.forEach((p, i) => position(p, `${path}[${i}]`));
  };

  const ring = (r: unknown, path: string) => {
    if (!Array.isArray(r) || r.length < 4) {
      problems.push(`${path} must be a closed ring of at least 4 positions`);
      return;
    }
    const ok = r.map((p, i) => position(p, `${path}[${i}]`)).every(Boolean);
    const [first, last] = [r[0] as Position, r[r.length - 1] as Position];
    if (ok && (first[0] !== last[0] || first[1] !== last[1])) {
      problems.push(`${path} must be closed (first and last positions equal)`);
    }
  };

  const polygon = (poly: unknown, path: string) => {
    if (!Array.isArray(poly) || poly.length < 1) {
      problems.push(`${path} must contain at least one ring`);
      return;
    }
    poly.forEach((r, i) => ring(r, `${path}[${i}]`));
  };

  const many = (
    items: unknown,
    path: string,
    each: (item: unknown, path: string) => void,
  ) => {
    if (!Array.isArray(items) || items.length < 1) {
      problems.push(`${path} must be a non-empty array`);
      return;
    }
    items.forEach((item, i) => each(item, `${path}[${i}]`));
  };

  switch (type as WorkGeometryType) {
    case 'LineString':
      line(coordinates, 'coordinates');
      break;
    case 'MultiLineString':
      many(coordinates, 'coordinates', line);
      break;
    case 'Polygon':
      polygon(coordinates, 'coordinates');
      break;
    case 'MultiPolygon':
      many(coordinates, 'coordinates', polygon);
      break;
  }

  if (vertices > rules.maxVertices) {
    problems.push(
      `geometry has ${vertices} vertices; the maximum is ${rules.maxVertices}`,
    );
  }
  // Report at most a handful of coordinate problems, not thousands.
  return problems.slice(0, 10);
}

/** class-validator decorator wrapping validateWorkGeometry. */
export function IsWorkGeometry(
  options?: ValidationOptions,
  rules: GeometryRules = WORK_SITE_RULES,
): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      name: 'isWorkGeometry',
      target: target.constructor,
      propertyName: propertyKey as string,
      options,
      validator: {
        validate: (value: unknown) =>
          validateWorkGeometry(value, rules).length === 0,
        defaultMessage: (args) =>
          `${args?.property ?? 'geometry'}: ${validateWorkGeometry(args?.value, rules).join('; ')}`,
      },
    });
  };
}
