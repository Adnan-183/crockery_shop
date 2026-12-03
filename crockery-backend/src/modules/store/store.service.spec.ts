import { ConflictException, NotFoundException } from '@nestjs/common';
import { StoreService } from './store.service';

function makePrisma(overrides: any = {}) {
  const db: any = {
    user: { findUnique: jest.fn(async () => ({ id: 'owner-1' })) },
    store: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: 'store-1', ...data })),
    },
    storeUser: { create: jest.fn(async () => ({})) },
    storeSettings: { create: jest.fn(async () => ({})) },
    ...overrides,
  };
  db.$transaction = jest.fn((cb: any) => cb(db));
  return db;
}

describe('StoreService.create - Platform SuperAdmin creation, ownerId now optional', () => {
  it('creates a Store with no owner and no StoreUser row when ownerId is omitted (SuperAdmin stays membership-free)', async () => {
    const prisma = makePrisma();
    const service = new StoreService(prisma);

    const result = await service.create({
      name: 'Noor Fashion',
      slug: 'noor-fashion',
    } as any);

    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.store.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ownerId: null }),
      }),
    );
    expect(prisma.storeUser.create).not.toHaveBeenCalled();
    expect(result.message).toBe('Store created successfully');
  });

  it('still creates the OWNER StoreUser row when ownerId is explicitly provided (backward compatible)', async () => {
    const prisma = makePrisma();
    const service = new StoreService(prisma);

    await service.create({
      name: 'ABC Boutique',
      slug: 'abc-boutique',
      ownerId: 'owner-1',
    } as any);

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'owner-1' },
    });
    expect(prisma.storeUser.create).toHaveBeenCalledWith({
      data: { storeId: 'store-1', userId: 'owner-1', storeRole: 'OWNER' },
    });
  });

  it('404s when an explicitly provided ownerId does not resolve to a real user', async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn(async () => null) },
    });
    const service = new StoreService(prisma);

    await expect(
      service.create({ name: 'X', slug: 'x', ownerId: 'missing' } as any),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.store.create).not.toHaveBeenCalled();
  });

  it('409s on a duplicate slug, with or without ownerId', async () => {
    const prisma = makePrisma({
      store: {
        findUnique: jest.fn(async () => ({ id: 'existing' })),
        create: jest.fn(),
      },
    });
    const service = new StoreService(prisma);

    await expect(
      service.create({ name: 'Dup', slug: 'dup' } as any),
    ).rejects.toThrow(ConflictException);
    expect(prisma.store.create).not.toHaveBeenCalled();
  });

  it('creates default StoreSettings regardless of whether an owner was given', async () => {
    const prisma = makePrisma();
    const service = new StoreService(prisma);

    await service.create({ name: 'No Owner', slug: 'no-owner' } as any);

    expect(prisma.storeSettings.create).toHaveBeenCalledWith({
      data: { storeId: 'store-1', currency: 'PKR', timezone: 'Asia/Karachi' },
    });
  });
});

describe('StoreService - lookup, listing and activation', () => {
  const stores: any[] = [
    { id: 's1', slug: 'basant', isActive: true, settings: {} },
    { id: 's2', slug: 'closed', isActive: false, settings: {} },
  ];
  const makePrisma = () => ({
    store: {
      findUnique: jest.fn(
        async ({ where }: any) =>
          stores.find((s) => s.id === where.id || s.slug === where.slug) ??
          null,
      ),
      findMany: jest.fn(async () => [stores[0]]),
      count: jest.fn(async () => 21),
      update: jest.fn(async ({ where, data }: any) => ({
        ...stores.find((s) => s.id === where.id),
        ...data,
      })),
    },
  });

  it('the storefront only ever resolves an active store; an inactive one is a plain 404', async () => {
    const service = new StoreService(makePrisma() as any);
    await expect(service.findActiveBySlug('basant')).resolves.toMatchObject({
      id: 's1',
    });
    await expect(service.findActiveBySlug('closed')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.findActiveBySlug('missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('lists with paging, case-insensitive search on name and slug, and an active filter', async () => {
    const prisma = makePrisma();
    const res = await new StoreService(prisma as any).findAll({
      page: 3,
      limit: 10,
      search: 'Bas',
      isActive: true,
    } as any);
    const args = prisma.store.findMany.mock.calls[0] as any[];
    expect(args[0]).toMatchObject({
      skip: 20,
      take: 10,
      where: {
        isActive: true,
        OR: [
          { name: { contains: 'Bas', mode: 'insensitive' } },
          { slug: { contains: 'Bas', mode: 'insensitive' } },
        ],
      },
    });
    expect(res.meta).toEqual({ total: 21, page: 3, limit: 10, totalPages: 3 });
  });

  it('activates and deactivates a store, and 404s for an unknown id without writing', async () => {
    const prisma = makePrisma();
    const service = new StoreService(prisma as any);
    await expect(service.deactivate('s1')).resolves.toMatchObject({
      data: { isActive: false },
    });
    await expect(service.activate('s2')).resolves.toMatchObject({
      data: { isActive: true },
    });
    prisma.store.update.mockClear();
    await expect(service.activate('nope')).rejects.toThrow(NotFoundException);
    await expect(service.deactivate('nope')).rejects.toThrow(NotFoundException);
    expect(prisma.store.update).not.toHaveBeenCalled();
  });
});
