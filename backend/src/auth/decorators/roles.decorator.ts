import { SetMetadata } from '@nestjs/common';
import { MembershipRole } from '../../generated/prisma/client';

export const ROLES_KEY = 'roles';

/**
 * Requires the caller to hold at least one of the roles (in any active
 * membership). Organization-level scoping is enforced in the services.
 */
export const Roles = (...roles: MembershipRole[]) =>
  SetMetadata(ROLES_KEY, roles);
