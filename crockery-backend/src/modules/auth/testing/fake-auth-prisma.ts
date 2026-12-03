import * as bcrypt from 'bcrypt';

export const PASSWORD = 'Passw0rd!';

export interface FakeUser {
  id: string;
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string | null;
  loginAttempts: number;
  isBlocked: boolean;
  maxLockedUntil: Date | null;
  isVerified: boolean;
  roleId: string;
  role: { id: string; name: string; permissions: unknown[] };
}

export interface FakeSession {
  id: string;
  userId: string;
  expiresAt: Date;
  invalidatedAt: Date | null;
  refreshTokenHash: string;
  refreshTokenExpiresAt: Date;
}

function pick(obj: any, select?: any): any {
  if (!select) return obj;
  const out: any = {};
  for (const [key, value] of Object.entries(select)) {
    if (!value) continue;
    out[key] = value === true ? obj[key] : pick(obj[key], (value as any).select);
  }
  return out;
}

export function buildFakeAuthPrisma() {
  const hash = bcrypt.hashSync(PASSWORD, 4);
  const userRole = { id: 'role-user', name: 'user', permissions: [] };
  const superRole = { id: 'role-super', name: 'SuperAdmin', permissions: [] };

  const mkUser = (id: string, role: typeof userRole, extra: Partial<FakeUser> = {}): FakeUser => ({
    id,
    email: `${id}@example.com`,
    passwordHash: hash,
    firstName: id.toUpperCase(),
    lastName: 'Tester',
    loginAttempts: 0,
    isBlocked: false,
    maxLockedUntil: null,
    isVerified: true,
    roleId: role.id,
    role,
    ...extra,
  });

  const users: FakeUser[] = [
    mkUser('u1', userRole),
    mkUser('u2', userRole),
    mkUser('super', superRole),
    mkUser('unverified', userRole, { isVerified: false }),
  ];

  const mkStore = (id: string, name: string, isActive = true) => ({
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    isActive,
    // fields that must NEVER leak through /auth/me
    ownerId: 'someone',
    description: 'internal description',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const stores = [
    mkStore('store-a', 'Alpha Store'),
    mkStore('store-b', 'Bravo Store', false),
    mkStore('store-c', 'Charlie Store'),
    mkStore('store-d', 'Delta Store'),
  ];

  const memberships = [
    { userId: 'u1', storeId: 'store-a', storeRole: 'OWNER', id: 'su1', createdAt: new Date() },
    { userId: 'u1', storeId: 'store-b', storeRole: 'STAFF', id: 'su2', createdAt: new Date() },
    { userId: 'u2', storeId: 'store-c', storeRole: 'ADMIN', id: 'su3', createdAt: new Date() },
    { userId: 'super', storeId: 'store-a', storeRole: 'STAFF', id: 'su4', createdAt: new Date() },
  ];

  const sessions: FakeSession[] = [];
  let sessionSeq = 0;

  const matchSession = (where: any, s: FakeSession) =>
    Object.entries(where).every(([k, v]) => (s as any)[k] === v);

  const prisma: any = {
    user: {
      findUnique: jest.fn(async ({ where, select }: any) => {
        const u = users.find((x) => (where.id ? x.id === where.id : x.email === where.email));
        return u ? pick(u, select) : null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const u = users.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries<any>(data)) {
          (u as any)[k] = v && typeof v === 'object' && 'increment' in v ? (u as any)[k] + v.increment : v;
        }
        return u;
      }),
    },
    session: {
      create: jest.fn(async ({ data }: any) => {
        const s: FakeSession = { id: `sess-${++sessionSeq}`, invalidatedAt: null, ...data };
        sessions.push(s);
        return s;
      }),
      findUnique: jest.fn(async ({ where }: any) => sessions.find((s) => matchSession(where, s)) ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const targets = sessions.filter((s) => matchSession(where, s));
        targets.forEach((s) => Object.assign(s, data));
        return { count: targets.length };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const s = sessions.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      }),
    },
    storeUser: {
      findMany: jest.fn(async ({ where, select }: any) =>
        memberships
          .filter((m) => m.userId === where.userId)
          .map((m) => ({ ...m, store: stores.find((s) => s.id === m.storeId)! }))
          .sort((a, b) => a.store.name.localeCompare(b.store.name))
          .map((m) => pick(m, select)),
      ),
    },
    store: {
      findMany: jest.fn(async ({ select, take }: any) =>
        [...stores]
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, take)
          .map((s) => pick(s, select)),
      ),
    },
  };

  return { prisma, users, sessions, stores, memberships };
}
