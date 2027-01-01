import { Injectable } from '@nestjs/common';
import { JurisdictionLevel, Prisma } from '../generated/prisma/client';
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

/** What to compare against existing permits: a stored permit, or draft geometries. */
export type ConflictSubject =
  { permitId: string } | { geometries: WorkGeometry[] };

export interface NearbyPermitQuery {
  subject: ConflictSubject;
  bufferMeters: number;
  /** Only permits in these statuses are candidates. */
  statuses: readonly string[];
  /** Only permits whose work period intersects this range (YYYY-MM-DD). */
  periodFrom: string;
  periodTo: string;
  excludePermitId?: string;
}

/** Spatial relationship between the subject and one nearby permit. */
export interface NearbyPermit {
  permitId: string;
  startDate: Date;
  endDate: Date;
  /** True if any work site geometrically intersects (ST_Intersects). */
  directOverlap: boolean;
  /** Shortest geodesic distance between the work sites, in metres (0 if overlapping). */
  distanceMeters: number;
  /** ST_Dimension of the intersection (0 point, 1 line, 2 area); null if not overlapping. */
  intersectionDimension: number | null;
  /**
   * Length of work running within the buffer distance of the other permit's
   * work, in metres: the larger of the two directions. A crossing yields
   * about twice the buffer; a shared alignment yields its length.
   */
  sharedLengthMeters: number;
  /** Area of direct overlap, in square metres (polygons only). */
  sharedAreaSqMeters: number;
  /** The intersection, or the shortest line between the sites if they do not touch. */
  location: WorkGeometry | Record<string, unknown>;
}

export interface CoveringAuthority {
  organizationId: string;
  name: string;
  level: JurisdictionLevel;
  parentOrganizationId: string | null;
}

export interface JurisdictionArea extends CoveringAuthority {
  code: string;
  area: Record<string, unknown>;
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

  /**
   * Existing permits whose work sites intersect or come within
   * `bufferMeters` of the subject's work sites, with the measurements needed
   * to classify the conflict.
   *
   * Distances and buffers use the geography type (metres on the WGS 84
   * ellipsoid). Applying ST_Buffer to the geometry type would buffer in
   * degrees: 5 "units" would be about 550 km.
   */
  async findNearbyPermits(
    query: NearbyPermitQuery,
    db: Db = this.prisma,
  ): Promise<NearbyPermit[]> {
    const subject =
      'permitId' in query.subject
        ? Prisma.sql`
            SELECT ST_Union(geom) AS g
            FROM permit_geometries
            WHERE permit_id = ${query.subject.permitId}::uuid`
        : Prisma.sql`
            SELECT ST_Union(ST_SetSRID(ST_GeomFromGeoJSON(doc), 4326)) AS g
            FROM jsonb_array_elements(${JSON.stringify(query.subject.geometries)}::jsonb) AS t(doc)`;
    const selfId = 'permitId' in query.subject ? query.subject.permitId : null;

    const rows = await db.$queryRaw<
      {
        permit_id: string;
        start_date: Date;
        end_date: Date;
        direct_overlap: boolean;
        distance_m: number;
        dimension: number | null;
        shared_length_m: number;
        shared_area_m2: number;
        location: NearbyPermit['location'];
      }[]
    >`
      WITH subject AS (${subject}),
      candidates AS (
        -- Candidate work sites within the buffer. ST_DWithin on geography
        -- uses the GIST index on (geom::geography).
        SELECT pg.permit_id, ST_Union(pg.geom) AS g
        FROM permit_geometries pg
        JOIN permits p ON p.id = pg.permit_id
        CROSS JOIN subject s
        WHERE s.g IS NOT NULL
          AND p.status::text = ANY(${[...query.statuses]}::text[])
          AND p.start_date <= ${query.periodTo}::date
          AND p.end_date >= ${query.periodFrom}::date
          AND p.id IS DISTINCT FROM ${selfId}::uuid
          AND p.id IS DISTINCT FROM ${query.excludePermitId ?? null}::uuid
          AND ST_DWithin(pg.geom::geography, s.g::geography, ${query.bufferMeters}::float8)
        GROUP BY pg.permit_id
      ),
      intersected AS (
        SELECT c.permit_id,
               s.g AS a,
               c.g AS b,
               ST_Intersects(s.g, c.g) AS direct_overlap,
               ST_Intersection(s.g, c.g) AS overlap_planar
        FROM candidates c CROSS JOIN subject s
      ),
      measured AS (
        -- Which computation is numerically reliable depends on the operation:
        --   * The overlap of the two original shapes is computed on geometry,
        --     from the exact input coordinates (reprojecting first can turn a
        --     shared alignment into a single point). If that ever comes back
        --     empty for shapes that do intersect, fall back to geography.
        --   * Anything involving a computed buffer runs on geography, which
        --     PostGIS evaluates in a local metric projection: in degree space
        --     a trench lying wholly inside another's 5 m buffer can intersect
        --     to an empty result.
        -- The yes/no overlap test stays on geometry (GEOS predicates are exact).
        SELECT i.permit_id, i.a, i.b, i.direct_overlap,
               CASE WHEN i.direct_overlap AND ST_IsEmpty(i.overlap_planar)
                    THEN ST_Intersection(i.a::geography, i.b::geography)::geometry
                    ELSE i.overlap_planar END AS overlap
        FROM intersected i
      )
      SELECT m.permit_id,
             p.start_date,
             p.end_date,
             m.direct_overlap,
             ST_Distance(m.a::geography, m.b::geography) AS distance_m,
             CASE WHEN m.direct_overlap THEN ST_Dimension(m.overlap) END AS dimension,
             GREATEST(
               ST_Length(ST_Intersection(ST_Buffer(m.a::geography, ${query.bufferMeters}::float8), m.b::geography)),
               ST_Length(ST_Intersection(ST_Buffer(m.b::geography, ${query.bufferMeters}::float8), m.a::geography))
             ) AS shared_length_m,
             CASE WHEN m.direct_overlap THEN ST_Area(m.overlap::geography) ELSE 0 END AS shared_area_m2,
             ST_AsGeoJSON(
               CASE WHEN m.direct_overlap THEN m.overlap ELSE ST_ShortestLine(m.a, m.b) END,
               ${GEOJSON_DECIMALS}::int
             )::json AS location
      FROM measured m
      JOIN permits p ON p.id = m.permit_id
      ORDER BY distance_m, m.permit_id
    `;

    return rows.map((row) => ({
      permitId: row.permit_id,
      startDate: row.start_date,
      endDate: row.end_date,
      directOverlap: row.direct_overlap,
      distanceMeters: Number(row.distance_m),
      intersectionDimension:
        row.dimension === null ? null : Number(row.dimension),
      sharedLengthMeters: Number(row.shared_length_m),
      sharedAreaSqMeters: Number(row.shared_area_m2),
      location: row.location,
    }));
  }

  /** Stores a conflict's location (intersection or shortest line). */
  async setConflictLocation(
    tx: Db,
    conflictId: string,
    location: NearbyPermit['location'],
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE conflicts
      SET intersection_geom = ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(location)}), 4326)
      WHERE id = ${conflictId}::uuid
    `;
  }

  async conflictLocations(
    conflictIds: string[],
    db: Db = this.prisma,
  ): Promise<Map<string, Record<string, unknown>>> {
    if (conflictIds.length === 0) return new Map();
    const rows = await db.$queryRaw<
      { id: string; location: Record<string, unknown> }[]
    >`
      SELECT id, ST_AsGeoJSON(intersection_geom, ${GEOJSON_DECIMALS}::int)::json AS location
      FROM conflicts
      WHERE id = ANY(${conflictIds}::uuid[]) AND intersection_geom IS NOT NULL
    `;
    return new Map(rows.map((row) => [row.id, row.location]));
  }

  /**
   * Active authorities whose jurisdiction boundary the work touches. The
   * subject is a stored permit or a set of planned geometries.
   */
  async authoritiesCovering(
    subject: ConflictSubject,
    db: Db = this.prisma,
  ): Promise<CoveringAuthority[]> {
    const work =
      'permitId' in subject
        ? Prisma.sql`
            SELECT ST_Union(geom) AS g
            FROM permit_geometries
            WHERE permit_id = ${subject.permitId}::uuid`
        : Prisma.sql`
            SELECT ST_Union(ST_SetSRID(ST_GeomFromGeoJSON(doc), 4326)) AS g
            FROM jsonb_array_elements(${JSON.stringify(subject.geometries)}::jsonb) AS t(doc)`;

    const rows = await db.$queryRaw<
      {
        id: string;
        name: string;
        jurisdiction_level: JurisdictionLevel;
        parent_organization_id: string | null;
      }[]
    >`
      WITH work AS (${work})
      SELECT o.id, o.name, o.jurisdiction_level, o.parent_organization_id
      FROM organizations o CROSS JOIN work w
      WHERE o.type = 'AUTHORITY'
        AND o.is_active
        AND o.jurisdiction_geom IS NOT NULL
        AND w.g IS NOT NULL
        AND ST_Intersects(o.jurisdiction_geom, w.g)
      ORDER BY o.jurisdiction_level, o.name
    `;
    return rows.map((row) => ({
      organizationId: row.id,
      name: row.name,
      level: row.jurisdiction_level,
      parentOrganizationId: row.parent_organization_id,
    }));
  }

  /** Stores (or clears) an authority's boundary, always as a MultiPolygon. */
  async setJurisdictionArea(
    tx: Db,
    organizationId: string,
    area: WorkGeometry | null,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE organizations
      SET jurisdiction_geom = CASE
            WHEN ${area === null}::boolean THEN NULL
            ELSE ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${area === null ? null : JSON.stringify(area)}), 4326))
          END
      WHERE id = ${organizationId}::uuid
    `;
  }

  /** Boundaries of all active authorities that have one (for maps). */
  async jurisdictionAreas(db: Db = this.prisma): Promise<JurisdictionArea[]> {
    const rows = await db.$queryRaw<
      {
        id: string;
        name: string;
        code: string;
        jurisdiction_level: JurisdictionLevel;
        parent_organization_id: string | null;
        area: Record<string, unknown>;
      }[]
    >`
      SELECT id, name, code, jurisdiction_level, parent_organization_id,
             ST_AsGeoJSON(jurisdiction_geom, 6)::json AS area
      FROM organizations
      WHERE type = 'AUTHORITY' AND is_active AND jurisdiction_geom IS NOT NULL
      ORDER BY jurisdiction_level, name
    `;
    return rows.map((row) => ({
      organizationId: row.id,
      name: row.name,
      code: row.code,
      level: row.jurisdiction_level,
      parentOrganizationId: row.parent_organization_id,
      area: row.area,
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
