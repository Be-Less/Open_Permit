import { Prisma } from '../generated/prisma/client';

/**
 * The only shape in which users leave the service layer. Never includes
 * passwordHash; every user query in this module must use it.
 */
export const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  name: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export const USER_DETAIL_SELECT = {
  ...USER_PUBLIC_SELECT,
  memberships: {
    select: {
      id: true,
      organizationId: true,
      role: true,
      status: true,
      isPrimary: true,
      organization: {
        select: { name: true, code: true, type: true, jurisdictionLevel: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{
  select: typeof USER_PUBLIC_SELECT;
}>;
export type UserDetail = Prisma.UserGetPayload<{
  select: typeof USER_DETAIL_SELECT;
}>;
