/** Entity types that appear in the audit log. */
export const AUDIT_ENTITY_TYPES = [
  'user',
  'organization',
  'membership',
  'permit',
  'conflict',
  'project',
  'organization_request',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/**
 * Audit actions, named `<entity>.<event>`. Keep these stable: they are
 * queried by auditors and must mean the same thing years from now.
 */
export const AuditAction = {
  AuthLoginSucceeded: 'auth.login_succeeded',
  AuthLoginFailed: 'auth.login_failed',
  UserRegistered: 'user.registered',
  UserUpdated: 'user.updated',
  AdminCreated: 'user.admin_created',
  OrganizationCreated: 'organization.created',
  OrganizationUpdated: 'organization.updated',
  OrganizationJurisdictionSet: 'organization.jurisdiction_set',
  MembershipRequested: 'membership.requested',
  MembershipAdded: 'membership.added',
  MembershipUpdated: 'membership.updated',
  PermitCreated: 'permit.created',
  PermitUpdated: 'permit.updated',
  PermitDeleted: 'permit.deleted',
  PermitStatusChanged: 'permit.status_changed',
  PermitConflictOverride: 'permit.conflict_override',
  ProjectContractorAssigned: 'project.contractor_assigned',
  ProjectContractorRemoved: 'project.contractor_removed',
  ProjectUpdated: 'project.updated',
  ProjectRestorationVerified: 'project.restoration_verified',
  PermitAuthorityDecision: 'permit.authority_decision',
  PermitCommented: 'permit.commented',
  OrganizationRequestSubmitted: 'organization_request.submitted',
  OrganizationRequestApproved: 'organization_request.approved',
  OrganizationRequestDeclined: 'organization_request.declined',
  ConflictDetected: 'conflict.detected',
  ConflictReclassified: 'conflict.reclassified',
  ConflictReopened: 'conflict.reopened',
  ConflictCleared: 'conflict.cleared',
  ConflictStatusChanged: 'conflict.status_changed',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];
