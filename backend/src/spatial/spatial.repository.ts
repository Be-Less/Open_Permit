import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Bbox } from './bbox';
import { WorkGeometry } from './work-geometry';

export interface GeometryInput {
  geometry: WorkGeometry;
  label?: string | null;
  workWidthMeters?: number | null;
}

export interface StoredGeometry {
  id: string;
  permitId: string;
  label: string | null;
  workWidthMeters: number | null;
  geometry: WorkGeometry;
  /** Geodesic length of linear parts, in metres (0 for polygons). */
  lengthMeters: number;
  /** Geodesic area of polygonal parts, in square metres (0 for lines). */
  areaSqMeters: number;
}

export interface GeometryProblem {
  index: number;
  reason: string;
}

type Db = Prisma.TransactionClient;

// GeoJSON output precision: 7 decimals is about 1 cm at the equator.
const GEOJSON_DECIMALS = 7;

/**
 * The only place that reads or writes PostGIS geometry. Prisma cannot map
 * geometry columns, so this uses parameterised raw SQL ($queryRaw tagged
 * templates; values are never interpolated into the SQL text).
 *
 * Measurements use the geography type so results are in metres, not degrees.
 */
@Injectable()
export class SpatialRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Geometric validity as PostGIS sees it (self-intersections, degenerate
   * shapes, ...), plus an optional service-area containment check.
   */
  async validate(
    geometries: WorkGeometry[],
    serviceArea?: Bbox,
  ): Promise<GeometryProblem[]> {
    if (geometries.length === 0) return [];

    const rows = await this.prisma.$queryRaw<
      {
        idx: number;
        valid: boolean;
        reason: string;
        empty: boolean;
        inside: boolean | null;
      }[]
    >`
      WITH input AS (
        SELECT (ordinality - 1)::int AS idx,
               ST_SetSRID(ST_GeomFromGeoJSON(doc), 4326) AS g
        FROM jsonb_array_elements(${JSON.stringify(geometries)}::jsonb) WITH ORDINALITY AS t(doc, ordinality)
      )
      SELECT idx,
             ST_IsValid(g) AS valid,
             ST_IsValidReason(g) AS reason,
             ST_IsEmpty(g) AS empty,
             CASE WHEN ${serviceArea != null}::boolean
               THEN ST_CoveredBy(g, ST_MakeEnvelope(
                 ${serviceArea?.minLon ?? 0}::float8, ${serviceArea?.minLat ?? 0}::float8,
                 ${serviceArea?.maxLon ?? 0}::float8, ${serviceArea?.maxLat ?? 0}::float8, 4326))
             END AS inside
      FROM input
      ORDER BY idx
    `;

    const problems: GeometryProblem[] = [];
    for (const row of rows) {
      if (row.empty) {
        problems.push({ index: row.idx, reason: 'geometry is empty' });
      } else if (!row.valid) {
        problems.push({ index: row.idx, reason: row.reason });
      } else if (row.inside === false) {
        problems.push({
          index: row.idx,
          reason:
            'geometry lies outside the service area (check longitude/latitude order)',
        });
      }
    }
    return problems;
  }

  async insertGeometries(
    tx: Db,
    permitId: string,
    items: GeometryInput[],
  ): Promise<void> {
    for (const [position, item] of items.entries()) {
      await tx.$executeRaw`
        INSERT INTO permit_geometries (permit_id, position, geom, label, work_width_meters)
        VALUES (
          ${permitId}::uuid,
          ${position}::smallint,
          ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(item.geometry)}), 4326),
          ${item.label ?? null},
          ${item.workWidthMeters ?? null}::numeric
        )
      `;
    }
  }

  async replaceGeometries(
    tx: Db,
    permitId: string,
    items: GeometryInput[],
  ): Promise<void> {
    await tx.$executeRaw`DELETE FROM permit_geometries WHERE permit_id = ${permitId}::uuid`;
    await this.insertGeometries(tx, permitId, items);
  }

  async findByPermitIds(
    permitIds: string[],
    db: Db = this.prisma,
  ): Promise<StoredGeometry[]> {
    if (permitIds.length === 0) return [];
    const rows = await db.$queryRaw<
      {
        id: string;
        permit_id: string;
        label: string | null;
        work_width_meters: Prisma.Decimal | null;
        geometry: WorkGeometry;
        length_m: number;
        area_m2: number;
      }[]
    >`
      SELECT id, permit_id, label, work_width_meters,
             ST_AsGeoJSON(geom, ${GEOJSON_DECIMALS}::int)::json AS geometry,
             ST_Length(geom::geography) AS length_m,
             ST_Area(geom::geography) AS area_m2
      FROM permit_geometries
      WHERE permit_id = ANY(${permitIds}::uuid[])
      ORDER BY permit_id, position
    `;
    return rows.map((row) => ({
      id: row.id,
      permitId: row.permit_id,
      label: row.label,
      workWidthMeters:
        row.work_width_meters === null ? null : Number(row.work_width_meters),
      geometry: row.geometry,
      lengthMeters: Number(row.length_m),
      areaSqMeters: Number(row.area_m2),
    }));
  }

  /** Permits with at least one geometry intersecting the box (uses the GIST index). */
  async permitIdsIntersecting(bbox: Bbox): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ permit_id: string }[]>`
      SELECT DISTINCT permit_id
      FROM permit_geometries
      WHERE ST_Intersects(
        geom,
        ST_MakeEnvelope(${bbox.minLon}::float8, ${bbox.minLat}::float8,
                        ${bbox.maxLon}::float8, ${bbox.maxLat}::float8, 4326)
      )
    `;
    return rows.map((row) => row.permit_id);
  }
}
