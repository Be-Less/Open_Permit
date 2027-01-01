import { diff, snapshot } from './audit-diff';

describe('audit snapshots', () => {
  const user = {
    name: 'Sita',
    email: 'sita@example.test',
    status: 'ACTIVE',
    passwordHash: '$argon2id$secret',
    lastLoginAt: new Date('2027-01-01T10:00:00.000Z'),
    phone: undefined as string | undefined,
  };

  it('snapshot copies only the listed fields', () => {
    expect(snapshot(user, ['name', 'status'])).toEqual({
      name: 'Sita',
      status: 'ACTIVE',
    });
  });

  it('snapshot serializes dates and drops undefined values', () => {
    expect(snapshot(user, ['lastLoginAt', 'phone'])).toEqual({
      lastLoginAt: '2027-01-01T10:00:00.000Z',
    });
  });

  it('diff returns only the changed fields', () => {
    const after = {
      ...user,
      status: 'SUSPENDED',
      passwordHash: '$argon2id$other',
    };

    expect(diff(user, after, ['name', 'status'])).toEqual({
      before: { status: 'ACTIVE' },
      after: { status: 'SUSPENDED' },
    });
  });

  it('diff returns null when nothing changed', () => {
    expect(
      diff(user, { ...user }, ['name', 'status', 'lastLoginAt']),
    ).toBeNull();
  });

  it('diff compares dates by value and records null for cleared fields', () => {
    const sameInstant = {
      ...user,
      lastLoginAt: new Date(user.lastLoginAt.getTime()),
    };
    expect(diff(user, sameInstant, ['lastLoginAt'])).toBeNull();

    expect(
      diff({ contactEmail: 'a@b.c' }, { contactEmail: null }, ['contactEmail']),
    ).toEqual({
      before: { contactEmail: 'a@b.c' },
      after: { contactEmail: null },
    });
  });
});
