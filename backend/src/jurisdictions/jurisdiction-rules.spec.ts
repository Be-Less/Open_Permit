import { JurisdictionLevel } from '../generated/prisma/client';
import { RESPONSIBILITY_FOR_LEVEL, routeTo } from './jurisdiction-rules';

describe('jurisdiction rules', () => {
  it('municipalities and road agencies approve; wards are informed', () => {
    expect(RESPONSIBILITY_FOR_LEVEL).toEqual({
      MUNICIPALITY: 'APPROVAL',
      ROAD_AGENCY: 'APPROVAL',
      WARD: 'NOTIFICATION',
    });
  });

  it('splits the authorities covering some work into approvers and informed', () => {
    const { approvers, informed } = routeTo([
      {
        name: 'Budhanilkantha Municipality',
        level: JurisdictionLevel.MUNICIPALITY,
      },
      { name: 'Ward No. 3', level: JurisdictionLevel.WARD },
      { name: 'Department of Roads', level: JurisdictionLevel.ROAD_AGENCY },
    ]);
    expect(approvers.map((a) => a.name)).toEqual([
      'Budhanilkantha Municipality',
      'Department of Roads',
    ]);
    expect(informed.map((a) => [a.name, a.responsibility])).toEqual([
      ['Ward No. 3', 'NOTIFICATION'],
    ]);
  });

  it('nobody covering the work means nobody to approve', () => {
    expect(routeTo([])).toEqual({ approvers: [], informed: [] });
  });
});
