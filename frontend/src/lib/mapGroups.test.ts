import { describe, expect, it } from 'vitest';
import type { PermitStatus } from '../api/types';
import { MAP_GROUPS, mapGroupOf } from './mapGroups';

describe('mapGroupOf', () => {
  it('puts every active status in exactly one group', () => {
    const active: PermitStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION', 'APPROVED', 'IN_PROGRESS', 'COMPLETED'];
    for (const status of active) {
      expect(MAP_GROUPS.filter((g) => (g.statuses as readonly string[]).includes(status))).toHaveLength(1);
    }
    expect(mapGroupOf('IN_PROGRESS')?.label).toBe('Work under way');
  });

  it('leaves drafts, rejected and withdrawn applications off the map', () => {
    expect(mapGroupOf('DRAFT')).toBeNull();
    expect(mapGroupOf('REJECTED')).toBeNull();
    expect(mapGroupOf('CANCELLED')).toBeNull();
  });

  it('gives each group its own colour', () => {
    expect(new Set(MAP_GROUPS.map((g) => g.color)).size).toBe(MAP_GROUPS.length);
  });
});
