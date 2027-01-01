import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';
import { Bbox, parseBbox } from './bbox';
import { GeometryInput, SpatialRepository } from './spatial.repository';
import { WorkGeometry } from './work-geometry';

export interface WorkSiteInput {
  geometry: WorkGeometry;
  label?: string | null;
  workWidthMeters?: number | null;
}

/**
 * Prepares user-supplied work sites for storage or comparison: keeps only
 * the GeoJSON members that define the shape, then asks PostGIS whether each
 * geometry is valid (and inside the service area, if configured).
 */
@Injectable()
export class WorkSiteValidator {
  private readonly serviceArea?: Bbox;

  constructor(
    private readonly spatial: SpatialRepository,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    const bbox = config.get('SERVICE_AREA_BBOX', { infer: true });
    this.serviceArea = bbox ? (parseBbox(bbox) ?? undefined) : undefined;
  }

  /** Throws 400 listing every invalid geometry as `geometries[i].geometry: reason`. */
  async prepare(items: WorkSiteInput[]): Promise<GeometryInput[]> {
    // Rebuild each geometry from type + coordinates only, dropping any other
    // GeoJSON members (e.g. a legacy "crs" that would change interpretation).
    const cleaned: GeometryInput[] = items.map((item) => ({
      label: item.label ?? null,
      workWidthMeters: item.workWidthMeters ?? null,
      geometry: {
        type: item.geometry.type,
        coordinates: item.geometry.coordinates,
      } as WorkGeometry,
    }));

    const problems = await this.spatial.validate(
      cleaned.map((c) => c.geometry),
      this.serviceArea,
    );
    if (problems.length > 0) {
      throw new BadRequestException(
        problems.map((p) => `geometries[${p.index}].geometry: ${p.reason}`),
      );
    }
    return cleaned;
  }
}
