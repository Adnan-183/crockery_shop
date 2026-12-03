import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AttributeService } from './attribute.service';

function p2002() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function makePrisma(overrides: any = {}) {
  return {
    attribute: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
      delete: jest.fn(),
      ...overrides.attribute,
    },
    attributeValue: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      ...overrides.attributeValue,
    },
    productVariantAttribute: {
      count: jest.fn().mockResolvedValue(0),
      ...overrides.productVariantAttribute,
    },
  };
}

describe('AttributeService - create/uniqueness', () => {
  it('Store A can create an Attribute', async () => {
    const prisma = makePrisma({
      attribute: { create: jest.fn().mockResolvedValue({ id: 'attr-1', storeId: 'store-a' }) },
    });
    const service = new AttributeService(prisma as any);

    await service.create('store-a', { name: 'Color', slug: 'color' });

    expect(prisma.attribute.create).toHaveBeenCalledWith({
      data: { storeId: 'store-a', name: 'Color', slug: 'color' },
    });
  });

  it('allows the same attribute name in a different store', async () => {
    const prisma = makePrisma({
      attribute: { create: jest.fn().mockResolvedValue({ id: 'attr-x' }) },
    });
    const service = new AttributeService(prisma as any);

    await service.create('store-a', { name: 'Color', slug: 'color' });
    await service.create('store-b', { name: 'Color', slug: 'color' });

    expect(prisma.attribute.create).toHaveBeenNthCalledWith(1, {
      data: { storeId: 'store-a', name: 'Color', slug: 'color' },
    });
    expect(prisma.attribute.create).toHaveBeenNthCalledWith(2, {
      data: { storeId: 'store-b', name: 'Color', slug: 'color' },
    });
  });

  it('rejects a duplicate attribute name within the same store', async () => {
    const prisma = makePrisma({ attribute: { create: jest.fn().mockRejectedValue(p2002()) } });
    const service = new AttributeService(prisma as any);

    await expect(
      service.create('store-a', { name: 'Color', slug: 'color' }),
    ).rejects.toThrow(ConflictException);
  });
});

describe('AttributeService - tenant isolation', () => {
  it('cannot read an attribute belonging to another store', async () => {
    const prisma = makePrisma({ attribute: { findFirst: jest.fn().mockResolvedValue(null) } });
    const service = new AttributeService(prisma as any);

    await expect(service.findOne('store-a', 'attr-in-store-b')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('cannot modify an AttributeValue belonging to another store (via its parent Attribute)', async () => {
    const prisma = makePrisma({ attribute: { findFirst: jest.fn().mockResolvedValue(null) } });
    const service = new AttributeService(prisma as any);

    await expect(
      service.updateValue('store-a', 'attr-in-store-b', 'value-1', { value: 'Hack' }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.attributeValue.update).not.toHaveBeenCalled();
  });
});

describe('AttributeService - AttributeValue uniqueness scoped to Attribute', () => {
  it('rejects a duplicate value/slug within the same attribute', async () => {
    const prisma = makePrisma({
      attribute: { findFirst: jest.fn().mockResolvedValue({ id: 'attr-1', storeId: 'store-a' }) },
      attributeValue: { create: jest.fn().mockRejectedValue(p2002()) },
    });
    const service = new AttributeService(prisma as any);

    await expect(
      service.addValue('store-a', 'attr-1', { value: 'Black', slug: 'black' }),
    ).rejects.toThrow(ConflictException);
  });
});

describe('AttributeService - delete protection', () => {
  it('refuses to delete an AttributeValue used by a product variant', async () => {
    const prisma = makePrisma({
      attribute: { findFirst: jest.fn().mockResolvedValue({ id: 'attr-1', storeId: 'store-a' }) },
      attributeValue: { findFirst: jest.fn().mockResolvedValue({ id: 'val-1', attributeId: 'attr-1' }) },
      productVariantAttribute: { count: jest.fn().mockResolvedValue(1) },
    });
    const service = new AttributeService(prisma as any);

    await expect(service.removeValue('store-a', 'attr-1', 'val-1')).rejects.toThrow(
      ConflictException,
    );
    expect(prisma.attributeValue.delete).not.toHaveBeenCalled();
  });

  it('refuses to delete an Attribute while any of its values are used by a variant', async () => {
    const prisma = makePrisma({
      attribute: { findFirst: jest.fn().mockResolvedValue({ id: 'attr-1', storeId: 'store-a' }) },
      attributeValue: { count: jest.fn().mockResolvedValue(1) },
    });
    const service = new AttributeService(prisma as any);

    await expect(service.remove('store-a', 'attr-1')).rejects.toThrow(ConflictException);
    expect(prisma.attribute.delete).not.toHaveBeenCalled();
  });

  it('allows deleting an Attribute whose values are all unused', async () => {
    const prisma = makePrisma({
      attribute: {
        findFirst: jest.fn().mockResolvedValue({ id: 'attr-1', storeId: 'store-a' }),
        delete: jest.fn().mockResolvedValue({}),
      },
      attributeValue: { count: jest.fn().mockResolvedValue(0) },
    });
    const service = new AttributeService(prisma as any);

    await service.remove('store-a', 'attr-1');
    expect(prisma.attribute.delete).toHaveBeenCalledWith({ where: { id: 'attr-1' } });
  });
});
