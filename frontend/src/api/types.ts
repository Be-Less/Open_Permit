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

export type JurisdictionLevel = 'MUNICIPALITY' | 'ROAD_AGENCY' | 'WARD';
export type AuthorityDecision = 'PENDING' | 'APPROVED' | 'REJECTED' | 'MODIFICATION_REQUESTED';

export interface Membership {
  id: string;
  organizationId: string;
  role: Role;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  isPrimary: boolean;
  organization: { name: string; code: string; type: string; jurisdictionLevel: JurisdictionLevel | null };
}

/** An office responsible for a permit (from its location). */
export interface PermitAuthority {
  organizationId: string;
  name: string;
  level: JurisdictionLevel | null;
  responsibility: 'APPROVAL' | 'NOTIFICATION';
  decision: AuthorityDecision;
  decidedBy: { id: string; name: string } | null;
  decidedAt: string | null;
  comments: string | null;
}

export interface RoutedAuthority {
  organizationId: string;
  name: string;
  level: JurisdictionLevel;
  responsibility: 'APPROVAL' | 'NOTIFICATION';
}

export interface JurisdictionArea {
  organizationId: string;
  name: string;
  code: string;
  level: JurisdictionLevel;
  parentOrganizationId: string | null;
  area: Geometry;
}

export interface Comment {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string };
  organization: { id: string; name: string };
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
  jurisdictionLevel?: JurisdictionLevel | null;
  parentOrganizationId?: string | null;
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
  authorities: PermitAuthority[];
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

export type RegistrationDocumentKind =
  | 'REGISTRATION_CERTIFICATE'
  | 'PAN_VAT_CERTIFICATE'
  | 'AUTHORIZATION_LETTER'
  | 'CONTACT_ID'
  | 'OPERATING_LICENSE'
  | 'CONTRACTOR_LICENSE'
  | 'OFFICIAL_LETTER'
  | 'OTHER';
export type RequestableType = 'UTILITY_PROVIDER' | 'AUTHORITY' | 'CONTRACTOR';
export type OrganizationRequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED';

export interface RequirementDocument {
  kind: RegistrationDocumentKind;
  label: string;
  maxFiles: number;
}

export interface RegistrationRequirements {
  types: Record<RequestableType, { required: RequirementDocument[]; optional: RequirementDocument[]; panRequired: boolean }>;
  maxFileBytes: number;
  acceptedTypes: string[];
  /** multipart: files go with the form. direct: each file is uploaded to storage first. */
  uploadMode: 'multipart' | 'direct';
}

export interface UploadSlot {
  pathname: string;
  clientToken: string;
  ticket: string;
  expiresAt: number;
}

export interface OrganizationRequest {
  id: string;
  reference: string;
  status: OrganizationRequestStatus;
  type: RequestableType;
  name: string;
  code: string;
  panNumber: string | null;
  registrationNumber: string | null;
  address: string;
  phone: string;
  officialEmail: string;
  contactName: string;
  contactPosition: string;
  contactEmail: string;
  reviewNote: string | null;
  reviewedBy: { id: string; name: string } | null;
  reviewedAt: string | null;
  organizationId: string | null;
  createdAt: string;
  documents: {
    id: string;
    kind: RegistrationDocumentKind;
    label: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  }[];
}

export interface RequestStatus {
  reference: string;
  status: OrganizationRequestStatus;
  organizationName: string;
  submittedAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
}
