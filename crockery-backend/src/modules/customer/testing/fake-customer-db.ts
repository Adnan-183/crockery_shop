import { Prisma } from '@prisma/client';

export interface CustomerRow {
  id: string;
  storeId: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AddressRow {
  id: string;
  customerId: string;
  label: string | null;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateProvince: string | null;
  postalCode: string | null;
  country: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

const p2002 = (field: string) =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target: [field] },
  });

function contains(value: unknown, spec: { contains: string; mode?: string }) {
  if (typeof value !== 'string') return false;
  return spec.mode === 'insensitive'
    ? value.toLowerCase().includes(spec.contains.toLowerCase())
    : value.includes(spec.contains);
}

function matches(row: any, where: any = {}): boolean {
  return Object.entries(where).every(([key, cond]: [string, any]) => {
    if (key === 'AND') return (Array.isArray(cond) ? cond : [cond]).every((c) => matches(row, c));
    if (key === 'OR') return cond.some((c: any) => matches(row, c));
    if (cond && typeof cond === 'object' && 'contains' in cond) return contains(row[key], cond);
    return row[key] === cond;
  });
}

function sortRows<T>(rows: T[], orderBy: any[] = []): T[] {
  return [...rows].sort((a: any, b: any) => {
    for (const clause of orderBy) {
      const [field, dir] = Object.entries(clause)[0] as [string, string];
      const av = a[field] instanceof Date ? a[field].getTime() : a[field];
      const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (av === bv) continue;
      const cmp = av < bv ? -1 : 1;
      return dir === 'desc' ? -cmp : cmp;
    }
    return 0;
  });
}

/** In-memory Prisma double for customer + customer_address with the DB rules that matter. */
export function makeFakeCustomerDb(options: { locking?: boolean } = {}) {
  const locking = options.locking ?? true;
  const customers: CustomerRow[] = [];
  const addresses: AddressRow[] = [];
  const locks = new Map<string, Promise<void>>();
  const events: string[] = [];
  let seq = 0;
  const clock = () => new Date(2026, 0, 1, 0, 0, ++seq);

  const projectCustomer = (row: CustomerRow, select?: any) => {
    if (!select) return { ...row };
    const out: any = {};
    for (const [key, value] of Object.entries(select)) {
      if (!value) continue;
      if (key === 'addresses') {
        const rows = sortRows(addresses.filter((a) => a.customerId === row.id), (value as any).orderBy);
        out.addresses = rows.map((a) => projectAddress(a, (value as any).select));
      } else if (key === '_count') {
        out._count = { addresses: addresses.filter((a) => a.customerId === row.id).length };
      } else out[key] = (row as any)[key];
    }
    return out;
  };
  const projectAddress = (row: AddressRow, select?: any) => {
    if (!select) return { ...row };
    return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, (row as any)[k]]));
  };

  const assertUniqueContact = (candidate: Partial<CustomerRow>, ignoreId?: string) => {
    for (const field of ['email', 'phone'] as const) {
      const value = candidate[field];
      if (value === null || value === undefined) continue; // NULLs are distinct in Postgres
      const clash = customers.find(
        (c) => c.id !== ignoreId && c.storeId === candidate.storeId && c[field] === value,
      );
      if (clash) throw p2002(field);
    }
  };

  const assertSingleDefault = (customerId: string, ignoreId?: string) => {
    if (addresses.some((a) => a.customerId === customerId && a.isDefault && a.id !== ignoreId)) {
      throw p2002('customerId');
    }
  };

  const customer = {
    create: jest.fn(async ({ data, select }: any) => {
      await tick();
      const row: CustomerRow = {
        id: `c${++seq}`,
        firstName: null,
        lastName: null,
        email: null,
        phone: null,
        isActive: true,
        createdAt: clock(),
        updatedAt: clock(),
        ...data,
      };
      assertUniqueContact(row);
      customers.push(row);
      return projectCustomer(row, select);
    }),
    findFirst: jest.fn(async ({ where, select }: any) => {
      await tick();
      const row = customers.find((c) => matches(c, where));
      return row ? projectCustomer(row, select) : null;
    }),
    findMany: jest.fn(async ({ where, orderBy, skip = 0, take, select }: any) => {
      await tick();
      const rows = sortRows(customers.filter((c) => matches(c, where)), orderBy).slice(
        skip,
        take === undefined ? undefined : skip + take,
      );
      return rows.map((r) => projectCustomer(r, select));
    }),
    count: jest.fn(async ({ where }: any) => customers.filter((c) => matches(c, where)).length),
    update: jest.fn(async ({ where, data, select }: any) => {
      await tick();
      const row = customers.find((c) => c.id === where.id)!;
      const next = { ...row };
      for (const [k, v] of Object.entries(data)) if (v !== undefined) (next as any)[k] = v;
      assertUniqueContact(next, row.id);
      Object.assign(row, next, { updatedAt: clock() });
      return projectCustomer(row, select);
    }),
  };

  const customerAddress = {
    count: jest.fn(async ({ where }: any) => {
      await tick();
      return addresses.filter((a) => matches(a, where)).length;
    }),
    create: jest.fn(async ({ data, select }: any) => {
      await tick();
      const row: AddressRow = {
        id: `a${++seq}`,
        label: null,
        addressLine2: null,
        stateProvince: null,
        postalCode: null,
        isDefault: false,
        createdAt: clock(),
        updatedAt: clock(),
        ...data,
      };
      if (row.isDefault) assertSingleDefault(row.customerId);
      events.push('address.create');
      addresses.push(row);
      return projectAddress(row, select);
    }),
    findFirst: jest.fn(async ({ where, orderBy, select }: any) => {
      await tick();
      const row = sortRows(addresses.filter((a) => matches(a, where)), orderBy)[0];
      return row ? projectAddress(row, select) : null;
    }),
    findMany: jest.fn(async ({ where, orderBy, select }: any) => {
      await tick();
      return sortRows(addresses.filter((a) => matches(a, where)), orderBy).map((a) => projectAddress(a, select));
    }),
    update: jest.fn(async ({ where, data, select }: any) => {
      await tick();
      const row = addresses.find((a) => a.id === where.id)!;
      if (data.isDefault === true) assertSingleDefault(row.customerId, row.id);
      for (const [k, v] of Object.entries(data)) if (v !== undefined) (row as any)[k] = v;
      row.updatedAt = clock();
      return projectAddress(row, select);
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      await tick();
      const targets = addresses.filter((a) => matches(a, where));
      targets.forEach((a) => Object.assign(a, data));
      return { count: targets.length };
    }),
    delete: jest.fn(async ({ where }: any) => {
      await tick();
      const idx = addresses.findIndex((a) => a.id === where.id);
      return addresses.splice(idx, 1)[0];
    }),
  };

  const db: any = { customer, customerAddress };

  db.$transaction = async (cb: (tx: any) => Promise<unknown>) => {
    const held: Array<() => void> = [];
    const tx = {
      ...db,
      // SELECT ... FOR UPDATE on the customer row (store-scoped): FIFO row lock held to tx end.
      $queryRaw: async (_strings: TemplateStringsArray, customerId: string, storeId: string) => {
        await tick();
        const rows = customers.filter((c) => c.id === customerId && c.storeId === storeId);
        if (rows.length === 0) return [];
        if (locking) {
          const previous = locks.get(customerId) ?? Promise.resolve();
          let release!: () => void;
          const mine = new Promise<void>((resolve) => (release = resolve));
          locks.set(customerId, previous.then(() => mine));
          await previous;
          held.push(release);
        }
        events.push('lock');
        return rows.map((r) => ({ id: r.id }));
      },
    };
    try {
      return await cb(tx);
    } finally {
      held.forEach((release) => release());
    }
  };

  return {
    db,
    customers,
    addresses,
    events,
    defaultsOf: (customerId: string) => addresses.filter((a) => a.customerId === customerId && a.isDefault),
  };
}
