import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConflictSeverity,
  IntersectionKind,
  Prisma,
  SpatialRelation,
  TemporalRelation,
} from '../generated/prisma/client';
import type { EnvironmentVariables } from '../config/env.validation';
import { fromDbDate } from '../common/dates/calendar-date';
import {
  compareWorkPeriods,
  searchWindow,
  WorkPeriod,
} from '../scheduling/work-periods';
import {
  ConflictSubject,
  NearbyPermit,
  SpatialRepository,
} from '../spatial/spatial.repository';
import {
  ACTIVE_PERMIT_STATUSES,
  intersectionKindFor,
  SEVERITY_RANK,
  severityFor,
} from './conflict-rules';

/** A classified conflict between the subject and one other permit. */
export interface ConflictFinding {
  otherPermitId: string;
  severity: ConflictSeverity;
  spatialRelation: SpatialRelation;
  intersectionKind: IntersectionKind | null;
  temporalRelation: TemporalRelation;
  overlapStartDate: string | null;
  overlapEndDate: string | null;
  overlapDays: number | null;
  gapDays: number | null;
  distanceMeters: number;
  sharedLengthMeters: number;
  sharedAreaSqMeters: number | null;
  location: NearbyPermit['location'];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The conflict engine: spatial candidates from PostGIS combined with
 * temporal comparison. Stateless; persistence lives in ConflictsService.
 */
@Injectable()
export class ConflictDetectionService {
  readonly bufferMeters: number;
  readonly coordinationWindowDays: number;

  constructor(
    private readonly spatial: SpatialRepository,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.bufferMeters = config.get('CONFLICT_BUFFER_METERS', { infer: true });
    this.coordinationWindowDays = config.get('COORDINATION_WINDOW_DAYS', {
      infer: true,
    });
  }

  async findConflicts(
    subject: ConflictSubject,
    period: WorkPeriod,
    options: { excludePermitId?: string } = {},
    db?: Prisma.TransactionClient,
  ): Promise<ConflictFinding[]> {
    const window = searchWindow(period, this.coordinationWindowDays);
    const nearby = await this.spatial.findNearbyPermits(
      {
        subject,
        bufferMeters: this.bufferMeters,
        statuses: ACTIVE_PERMIT_STATUSES,
        periodFrom: window.startDate,
        periodTo: window.endDate,
        excludePermitId: options.excludePermitId,
      },
      db,
    );

    const findings: ConflictFinding[] = [];
    for (const candidate of nearby) {
      const temporal = compareWorkPeriods(
        period,
        {
          startDate: fromDbDate(candidate.startDate),
          endDate: fromDbDate(candidate.endDate),
        },
        this.coordinationWindowDays,
      );
      if (!temporal) continue;

      const spatialRelation = candidate.directOverlap
        ? SpatialRelation.OVERLAP
        : SpatialRelation.PROXIMITY;
      const temporalRelation = TemporalRelation[temporal.relation];
      const overlap = temporal.relation === 'OVERLAP' ? temporal : null;

      findings.push({
        otherPermitId: candidate.permitId,
        severity: severityFor(spatialRelation, temporalRelation),
        spatialRelation,
        intersectionKind: candidate.directOverlap
          ? intersectionKindFor(candidate.intersectionDimension ?? 0)
          : null,
        temporalRelation,
        overlapStartDate: overlap?.overlapStartDate ?? null,
        overlapEndDate: overlap?.overlapEndDate ?? null,
        overlapDays: overlap?.overlapDays ?? null,
        gapDays:
          temporal.relation === 'WITHIN_WINDOW' ? temporal.gapDays : null,
        distanceMeters: candidate.directOverlap
          ? 0
          : round2(candidate.distanceMeters),
        sharedLengthMeters: round2(candidate.sharedLengthMeters),
        sharedAreaSqMeters:
          candidate.sharedAreaSqMeters > 0
            ? round2(candidate.sharedAreaSqMeters)
            : null,
        location: candidate.location,
      });
    }

    // Most urgent first, then closest.
    return findings.sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        a.distanceMeters - b.distanceMeters,
    );
  }
}
