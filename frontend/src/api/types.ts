// Shapes returned by the OpenPermit API (only the fields the UI uses).

export type Role = 'ADMIN' | 'UTILITY_PROVIDER' | 'AUTHORITY' | 'CONTRACTOR';

export type PermitStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'REQUESTED_MODIFICATION'
  | 'APPROVED'
  | 'REJECTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type WorkType =
  | 'WATER_SUPPLY'
  | 'SEWERAGE'
  | 'DRAINAGE'
  | 'ELECTRICITY'
  | 'TELECOM'
  | 'GAS'
  | 'ROAD_WORKS'
  | 'OTHER';

export type Severity = 'CRITICAL' | 'WARNING' | 'COORDINATION' | 'INFO';
export type ConflictStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';

export type WorkflowAction =
  | 'submit'
  | 'startReview'
  | 'approve'
  | 'reject'
  | 'requestModification'
  | 'cancel'
  | 'startWork'
  | 'complete';

export type ProjectAction =
  | 'assignContractor'
  | 'removeContractor'
  | 'startWork'
  | 'updateProgress'
  | 'complete'
  | 'verifyRestoration';

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface Membership {
  id: string;
  organizationId: string;
  role: Role;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  isPrimary: boolean;
  organization: { name: string; code: string; type: string };
}

export interface Profile {
  id: string;
  name: string;
  email: string;
  status: string;
  memberships: Membership[];
}

export interface Organization {
  id: string;
  name: string;
  code: string;
  type: 'PLATFORM' | 'UTILITY_PROVIDER' | 'AUTHORITY' | 'CONTRACTOR';
  isActive: boolean;
}

export interface LineGeometry {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface Geometry {
  type: string;
  coordinates: unknown;
}

export interface PermitGeometry {
  id: string;
  label: string | null;
  geometry: Geometry;
  lengthMeters: number;
  areaSqMeters: number;
}

export interface Permit {
  id: string;
  permitNumber: string;
  status: PermitStatus;
  projectName: string;
  description: string | null;
  workType: WorkType;
  roadName: string;
  locationDescription: string | null;
  startDate: string;
  endDate: string;
  submittedAt: string | null;
  version: number;
  applicantOrganization: { id: string; name: string; code: string };
  createdBy: { id: string; name: string };
  createdAt: string;
  geometries?: PermitGeometry[];
  totalLengthMeters?: number;
  availableActions?: WorkflowAction[];
}

export interface PermitSummary {
  id: string;
  permitNumber: string;
  status: PermitStatus;
  workType: WorkType;
  startDate: string;
  endDate: string;
  applicantOrganization: { id: string; name: string };
}

export interface ConflictMetrics {
  severity: Severity;
  spatialRelation: 'OVERLAP' | 'PROXIMITY';
  intersectionKind: 'POINT' | 'LINEAR' | 'AREAL' | null;
  temporalRelation: 'OVERLAP' | 'WITHIN_WINDOW';
  overlapStartDate: string | null;
  overlapEndDate: string | null;
  overlapDays: number | null;
  gapDays: number | null;
  distanceMeters: number;
  sharedLengthMeters: number;
  location: Geometry | null;
}

export interface ConflictFinding extends ConflictMetrics {
  otherPermit: PermitSummary;
}

export interface Conflict extends ConflictMetrics {
  id: string;
  status: ConflictStatus;
  otherPermit?: PermitSummary;
  resolutionNotes: string | null;
  resolvedBy: { id: string; name: string } | null;
}

export interface HistoryEntry {
  fromStatus: PermitStatus | null;
  toStatus: PermitStatus;
  actor: { id: string; name: string };
  reason: string | null;
  createdAt: string;
}

export interface PermitHistory {
  statusHistory: HistoryEntry[];
  reviews: {
    id: string;
    decision: string;
    reviewer: { id: string; name: string };
    comments: string | null;
    conditions: string | null;
    conflictOverrideReason: string | null;
    createdAt: string;
  }[];
}

export interface Project {
  id: string;
  permit: {
    id: string;
    permitNumber: string;
    projectName: string;
    status: PermitStatus;
    workType: WorkType;
    roadName: string;
    startDate: string;
    endDate: string;
    applicantOrganization: { id: string; name: string };
  };
  progressPercent: number;
  actualStartDate: string | null;
  actualEndDate: string | null;
  restorationStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'VERIFIED';
  restorationCompletedAt: string | null;
  restorationNotes: string | null;
  contractors: { organizationId: string; name: string; code: string }[];
  progressUpdates?: {
    progressPercent: number;
    note: string | null;
    author: { id: string; name: string };
    createdAt: string;
  }[];
  availableActions?: ProjectAction[];
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  payload: Record<string, string> | null;
  readAt: string | null;
  createdAt: string;
}

export interface MemberRequest {
  id: string;
  userId: string;
  organizationId: string;
  role: Role;
  status: string;
  createdAt: string;
  user: { id: string; name: string; email: string };
}
