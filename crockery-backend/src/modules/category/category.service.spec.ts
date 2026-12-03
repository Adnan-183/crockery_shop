import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CategoryService } from './category.service';

function makePrisma(overrides: any = {}) {
  return {
    category: {
      create: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      ...overrides,
    },
  };
}

function p2002() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

describe('CategoryService - tenant isolation', () => {
  it('returns NotFoundException when reading a category that belongs to a different store', async () => {
    const prisma = makePrisma({ findFirst: jest.fn().mockResolvedValue(null) });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(service.findOne('store-a', 'category-in-store-b')).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.category.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'category-in-store-b', storeId: 'store-a' } }),
    );
  });

  it('cannot update a category belonging to another store', async () => {
    const prisma = makePrisma({ findFirst: jest.fn().mockResolvedValue(null) });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(
      service.update('store-a', 'category-in-store-b', { name: 'Hack' }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.category.update).not.toHaveBeenCalled();
  });

  it('cannot delete a category belonging to another store', async () => {
    const prisma = makePrisma({ findFirst: jest.fn().mockResolvedValue(null) });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(service.remove('store-a', 'category-in-store-b')).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });
});

describe('CategoryService - uniqueness', () => {
  it('allows the same slug in two different stores', async () => {
    const prisma = makePrisma({
      create: jest.fn().mockResolvedValue({ id: 'c1', storeId: 'store-a', slug: 'clothing' }),
    });
    const service = new CategoryService(prisma as any, {} as any);

    await service.create('store-a', { name: 'Clothing', slug: 'clothing' } as any);
    await service.create('store-b', { name: 'Clothing', slug: 'clothing' } as any);

    expect(prisma.category.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({ storeId: 'store-a', slug: 'clothing' }),
    });
    expect(prisma.category.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ storeId: 'store-b', slug: 'clothing' }),
    });
  });

  it('rejects a duplicate slug/name inside the same store as a ConflictException', async () => {
    const prisma = makePrisma({ create: jest.fn().mockRejectedValue(p2002()) });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(
      service.create('store-a', { name: 'Clothing', slug: 'clothing' } as any),
    ).rejects.toThrow(ConflictException);
  });
});

describe('CategoryService - parent category security', () => {
  it('rejects a parentId belonging to a different store', async () => {
    const prisma = makePrisma({ findFirst: jest.fn().mockResolvedValue(null) });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(
      service.create('store-a', {
        name: 'Sub',
        slug: 'sub',
        parentId: 'parent-in-store-b',
      } as any),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.category.create).not.toHaveBeenCalled();
  });

  it('rejects a category being set as its own parent', async () => {
    const prisma = makePrisma({
      findFirst: jest.fn().mockResolvedValue({ id: 'cat-1', storeId: 'store-a' }),
    });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(
      service.update('store-a', 'cat-1', { parentId: 'cat-1' } as any),
    ).rejects.toThrow(ConflictException);
    expect(prisma.category.update).not.toHaveBeenCalled();
  });
});

describe('CategoryService - delete protection', () => {
  it('refuses to delete a category that still has products', async () => {
    const prisma = makePrisma({
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'cat-1', _count: { products: 2, children: 0 } }),
    });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(service.remove('store-a', 'cat-1')).rejects.toThrow(ConflictException);
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });

  it('refuses to delete a category that still has child categories', async () => {
    const prisma = makePrisma({
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'cat-1', _count: { products: 0, children: 1 } }),
    });
    const service = new CategoryService(prisma as any, {} as any);

    await expect(service.remove('store-a', 'cat-1')).rejects.toThrow(ConflictException);
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });

  it('deletes a category with no products and no children', async () => {
    const prisma = makePrisma({
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'cat-1', _count: { products: 0, children: 0 } }),
      delete: jest.fn().mockResolvedValue({}),
    });
    const service = new CategoryService(prisma as any, {} as any);

    await service.remove('store-a', 'cat-1');
    expect(prisma.category.delete).toHaveBeenCalledWith({ where: { id: 'cat-1' } });
  });
});

describe('CategoryService - public storefront', () => {
  it('scopes public listing to the resolved active store and active categories only', async () => {
    const prisma = makePrisma();
    const storeService = {
      findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a', slug: 'store-a' }),
    };
    const service = new CategoryService(prisma as any, storeService as any);

    await service.findAllPublic('store-a', {});

    expect(storeService.findActiveBySlug).toHaveBeenCalledWith('store-a');
    expect(prisma.category.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ storeId: 'store-a', isActive: true }),
      }),
    );
  });

  it('rejects storefront requests for an inactive or unknown store without querying categories', async () => {
    const prisma = makePrisma();
    const storeService = {
      findActiveBySlug: jest.fn().mockRejectedValue(new NotFoundException('Store not found')),
    };
    const service = new CategoryService(prisma as any, storeService as any);

    await expect(service.findAllPublic('inactive-store', {})).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.category.findMany).not.toHaveBeenCalled();
  });

  it('cannot retrieve a category slug that belongs to a different store', async () => {
    const prisma = makePrisma({ findFirst: jest.fn().mockResolvedValue(null) });
    const storeService = {
      findActiveBySlug: jest.fn().mockResolvedValue({ id: 'store-a', slug: 'store-a' }),
    };
    const service = new CategoryService(prisma as any, storeService as any);

    await expect(
      service.findOnePublicBySlug('store-a', 'category-that-belongs-to-store-b'),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.category.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ storeId: 'store-a', isActive: true }),
      }),
    );
  });
});
