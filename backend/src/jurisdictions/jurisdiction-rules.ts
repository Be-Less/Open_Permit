import {
  AuthorityResponsibility,
  JurisdictionLevel,
} from '../generated/prisma/client';

/**
 * The part each kind of public body plays for work inside its boundary:
 * municipalities and road agencies own roads, so they approve; wards are
 * informed (and may respond) but do not approve.
 */
export const RESPONSIBILITY_FOR_LEVEL: Readonly<
  Record<JurisdictionLevel, AuthorityResponsibility>
> = {
  [JurisdictionLevel.MUNICIPALITY]: AuthorityResponsibility.APPROVAL,
  [JurisdictionLevel.ROAD_AGENCY]: AuthorityResponsibility.APPROVAL,
  [JurisdictionLevel.WARD]: AuthorityResponsibility.NOTIFICATION,
};

export interface RoutedAuthority {
  organizationId: string;
  name: string;
  level: JurisdictionLevel;
  responsibility: AuthorityResponsibility;
}

/** Splits the authorities covering some work into approvers and informed bodies. */
export function routeTo<T extends { level: JurisdictionLevel }>(
  covering: readonly T[],
): {
  approvers: (T & { responsibility: 'APPROVAL' })[];
  informed: (T & { responsibility: 'NOTIFICATION' })[];
} {
  const approvers: (T & { responsibility: 'APPROVAL' })[] = [];
  const informed: (T & { responsibility: 'NOTIFICATION' })[] = [];
  for (const authority of covering) {
    if (
      RESPONSIBILITY_FOR_LEVEL[authority.level] ===
      AuthorityResponsibility.APPROVAL
    ) {
      approvers.push({
        ...authority,
        responsibility: AuthorityResponsibility.APPROVAL,
      });
    } else {
      informed.push({
        ...authority,
        responsibility: AuthorityResponsibility.NOTIFICATION,
      });
    }
  }
  return { approvers, informed };
}
