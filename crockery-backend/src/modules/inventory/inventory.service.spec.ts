import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InventoryMovementType } from '@prisma/client';
import { InventoryService, LOW_STOCK_THRESHOLD } from './inventory.service';

function makeTx(initial = { id: 'inv-1', quantity: 20, reservedQuantity: 0 }) {
  return {
    inventory: {
      findFirst: jest.fn().mockResolvedValue({ ...initial }),
      findUnique: jest.fn().mockResolvedValue({ ...initial }),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({ id: 'inv-new' }),
    },
    inventoryMovement: { create: jest.fn().mockResolvedValue({}) },
    productVariant: { update: jest.fn().mockResolvedValue({}) },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
}

function makeService(tx: any = makeTx(), prismaOverrides: any = {}) {
  const prisma = {
    $transaction: jest.fn((cb: any) => cb(tx)),
    inventory: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    inventoryMovement: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    ...prismaOverrides,
  };
  return { service: new InventoryService(prisma as any), prisma, tx };
}

describe('InventoryService - adjustments', () => {
  it('+10 adjustment increases Inventory, records a signed movement, and syncs legacy stock', async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    prisma.inventory.findFirst.mockResolvedValue({ id: 'inv-1', productVariantId: 'v1' });

    const result = await service.adjust('store-a', 'v1', { quantity: 10, reason: 'Received' }, 'user-1');

    expect(tx.inventory.update).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { quantity: { increment: 10 } },
    });
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        storeId: 'store-a',
        inventoryId: 'inv-1',
        type: InventoryMovementType.ADJUSTMENT,
        quantity: 10,
        previousQuantity: 20,
        newQuantity: 30,
        reason: 'Received',
        createdById: 'user-1',
      }),
    });
    expect(tx.productVariant.update).toHaveBeenCalledWith({
      where: { id: 'v1' },
      data: { stock: 30 },
    });
    expect(result.data).toMatchObject({ previousQuantity: 20, newQuantity: 30, delta: 10 });
  });

  it('-5 adjustment uses the atomic conditional decrement, records -5, and syncs legacy stock', async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    prisma.inventory.findFirst.mockResolvedValue({ id: 'inv-1', productVariantId: 'v1' });

    await service.adjust('store-a', 'v1', { quantity: -5 }, 'user-1');

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.inventory.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ quantity: -5, previousQuantity: 20, newQuantity: 15 }),
    });
    expect(tx.productVariant.update).toHaveBeenCalledWith({
      where: { id: 'v1' },
      data: { stock: 15 },
    });
  });

  it('rejects an adjustment that would take stock below zero and writes nothing', async () => {
    const tx = makeTx();
    tx.$executeRaw.mockResolvedValue(0);
    const { service, prisma } = makeService(tx);
    prisma.inventory.findFirst.mockResolvedValue({ id: 'inv-1', productVariantId: 'v1' });

    await expect(service.adjust('store-a', 'v1', { quantity: -500 })).rejects.toThrow(
      BadRequestException,
    );
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    expect(tx.productVariant.update).not.toHaveBeenCalled();
  });

  it('rejects a zero-quantity adjustment', async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    prisma.inventory.findFirst.mockResolvedValue({ id: 'inv-1', productVariantId: 'v1' });

    await expect(service.adjust('store-a', 'v1', { quantity: 0 })).rejects.toThrow(
      BadRequestException,
    );
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });
});

describe('InventoryService - tenant isolation', () => {
  it('scopes every store-facing lookup by storeId and variant id', async () => {
    const { service, prisma } = makeService();
    prisma.inventory.findFirst.mockResolvedValue(null);

    await expect(service.findOne('store-a', 'variant-of-store-b')).rejects.toThrow(NotFoundException);
    expect(prisma.inventory.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productVariantId: 'variant-of-store-b', storeId: 'store-a' },
      }),
    );
  });

  it('cannot read movements of another store', async () => {
    const { service, prisma } = makeService();
    prisma.inventory.findFirst.mockResolvedValue(null);

    await expect(service.listMovements('store-a', 'variant-of-store-b', {})).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.inventoryMovement.findMany).not.toHaveBeenCalled();
  });

  it('cannot adjust inventory of another store and never opens a transaction', async () => {
    const { service, prisma } = makeService();
    prisma.inventory.findFirst.mockResolvedValue(null);

    await expect(service.adjust('store-a', 'variant-of-store-b', { quantity: 5 })).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('the mutation primitive itself refuses a variant whose inventory is in another store', async () => {
    const tx = makeTx();
    tx.inventory.findFirst.mockResolvedValue(null);
    const { service } = makeService(tx);

    await expect(
      service.decreaseStock(tx as any, {
        storeId: 'store-a',
        productVariantId: 'variant-of-store-b',
        quantity: 1,
      }),
    ).rejects.toThrow(NotFoundException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});

describe('InventoryService - movement semantics and legacy sync invariant', () => {
  it('decreaseStock defaults to SALE and increaseStock defaults to RESTOCK with signed deltas', async () => {
    const tx = makeTx();
    const { service } = makeService(tx);

    await service.decreaseStock(tx as any, { storeId: 's', productVariantId: 'v', quantity: 2 });
    await service.increaseStock(tx as any, { storeId: 's', productVariantId: 'v', quantity: 4 });

    const types = tx.inventoryMovement.create.mock.calls.map((c: any) => [c[0].data.type, c[0].data.quantity]);
    expect(types).toEqual([
      ['SALE', -2],
      ['RESTOCK', 4],
    ]);
  });

  it('every mutation leaves newQuantity === previousQuantity + delta and stock === newQuantity', async () => {
    const tx = makeTx({ id: 'inv-1', quantity: 20, reservedQuantity: 0 });
    const { service } = makeService(tx);

    await service.decreaseStock(tx as any, { storeId: 's', productVariantId: 'v', quantity: 2 });
    await service.increaseStock(tx as any, { storeId: 's', productVariantId: 'v', quantity: 7 });
    await service.increaseStock(tx as any, {
      storeId: 's',
      productVariantId: 'v',
      quantity: 1,
      type: InventoryMovementType.RETURN,
    });

    const movements = tx.inventoryMovement.create.mock.calls.map((c: any) => c[0].data);
    const stockWrites = tx.productVariant.update.mock.calls.map((c: any) => c[0].data.stock);

    movements.forEach((m: any, i: number) => {
      expect(m.newQuantity).toBe(m.previousQuantity + m.quantity);
      expect(stockWrites[i]).toBe(m.newQuantity);
    });
  });

  it('rejects non-positive or non-integer quantities on the convenience methods', () => {
    const tx = makeTx();
    const { service } = makeService(tx);

    expect(() =>
      service.decreaseStock(tx as any, { storeId: 's', productVariantId: 'v', quantity: 0 }),
    ).toThrow(BadRequestException);
    expect(() =>
      service.increaseStock(tx as any, { storeId: 's', productVariantId: 'v', quantity: 1.5 }),
    ).toThrow(BadRequestException);
  });
});

describe('InventoryService - concurrency', () => {
  it('two concurrent decrements of 3 against 5 in stock cannot oversell', async () => {
    // Fake row updated atomically by the conditional UPDATE, like Postgres.
    // Both callers read the SAME stale snapshot (quantity 5) before either writes.
    const row = { quantity: 5, reservedQuantity: 0 };
    const staleSnapshot = { id: 'inv-1', quantity: 5, reservedQuantity: 0 };

    const makeRacingTx = () => ({
      inventory: { findFirst: jest.fn().mockResolvedValue({ ...staleSnapshot }) },
      inventoryMovement: { create: jest.fn().mockResolvedValue({}) },
      productVariant: { update: jest.fn().mockResolvedValue({}) },
      $executeRaw: jest.fn(async (_strings: TemplateStringsArray, ...values: any[]) => {
        const decreaseBy = values[0] as number;
        if (row.quantity - row.reservedQuantity >= decreaseBy) {
          row.quantity -= decreaseBy;
          return 1;
        }
        return 0;
      }),
    });

    const txA = makeRacingTx();
    const txB = makeRacingTx();
    const { service } = makeService();

    const results = await Promise.allSettled([
      service.decreaseStock(txA as any, { storeId: 's', productVariantId: 'v', quantity: 3 }),
      service.decreaseStock(txB as any, { storeId: 's', productVariantId: 'v', quantity: 3 }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(row.quantity).toBe(2);
    expect(row.quantity).toBeGreaterThanOrEqual(0);
  });
});

describe('InventoryService - initial inventory', () => {
  it('creates the Inventory row and an INITIAL movement matching the initial stock', async () => {
    const tx = makeTx();
    const { service } = makeService(tx);

    await service.createInitialInventory(tx as any, {
      storeId: 'store-a',
      productVariantId: 'v1',
      initialQuantity: 12,
    });

    expect(tx.inventory.create).toHaveBeenCalledWith({
      data: { storeId: 'store-a', productVariantId: 'v1', quantity: 12, reservedQuantity: 0 },
    });
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: InventoryMovementType.INITIAL,
        quantity: 12,
        previousQuantity: 0,
        newQuantity: 12,
      }),
    });
  });

  it('still records an INITIAL movement when the initial stock is zero', async () => {
    const tx = makeTx();
    const { service } = makeService(tx);

    await service.createInitialInventory(tx as any, {
      storeId: 'store-a',
      productVariantId: 'v1',
      initialQuantity: 0,
    });

    expect(tx.inventoryMovement.create).toHaveBeenCalledTimes(1);
  });

  it('rejects negative or fractional initial stock', async () => {
    const tx = makeTx();
    const { service } = makeService(tx);

    for (const initialQuantity of [-1, 2.5]) {
      await expect(
        service.createInitialInventory(tx as any, {
          storeId: 'store-a',
          productVariantId: 'v1',
          initialQuantity,
        }),
      ).rejects.toThrow(BadRequestException);
    }
    expect(tx.inventory.create).not.toHaveBeenCalled();
  });
});

describe('InventoryService - availability', () => {
  it('available quantity is quantity minus reservedQuantity', async () => {
    const tx = makeTx({ id: 'inv-1', quantity: 10, reservedQuantity: 3 });
    const { service } = makeService(tx);

    await expect(service.getAvailableQuantity(tx as any, 'v1')).resolves.toBe(7);
  });

  it('computes availableQuantity in admin responses without storing it', async () => {
    const { service, prisma } = makeService();
    prisma.inventory.findFirst.mockResolvedValue({
      id: 'inv-1',
      productVariantId: 'v1',
      quantity: 10,
      reservedQuantity: 4,
      updatedAt: new Date(),
    });

    const result = await service.findOne('store-a', 'v1');
    expect(result.data.availableQuantity).toBe(6);
  });
});

describe('InventoryService.findAll (admin stock list)', () => {
  const row = (id: string, product: string, variant: string, sku: string, quantity: number, reserved = 0, image: string | null = null) => ({
    id: `inv-${id}`,
    productVariantId: `v-${id}`,
    quantity,
    reservedQuantity: reserved,
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    productVariant: { id: `v-${id}`, name: variant, sku, productId: `p-${product}`, product: { name: product, media: image ? [{ url: image }] : [] } },
  });
  const rows = [
    row('1', 'Tukkal Patang', 'Single', 'TUK-1', 50),
    row('2', 'Classic Patang', 'Pack of 10', 'CLS-10', 2, 0, 'https://img/cls.jpg'),
    row('3', 'Classic Patang', 'Single', 'CLS-1', 5, 5),
    row('4', 'Dor', '500 m', 'DOR-500', 3),
  ];
  const make = () => {
    const prisma = { inventory: { findMany: jest.fn().mockResolvedValue(rows) } };
    return { prisma, service: new InventoryService(prisma as any) };
  };

  it('only reads live products of this store, and orders rows by product then variant', async () => {
    const { prisma, service } = make();
    const res = await service.findAll('store-a', {});
    expect(prisma.inventory.findMany.mock.calls[0][0].where).toEqual({ storeId: 'store-a', productVariant: { product: { isDeleted: false } } });
    expect(res.data.map((r: any) => r.productVariant.sku)).toEqual(['CLS-10', 'CLS-1', 'DOR-500', 'TUK-1']);
    expect(res.data[0]).toMatchObject({ availableQuantity: 2, product: { id: 'p-Classic Patang', name: 'Classic Patang', imageUrl: 'https://img/cls.jpg' } });
  });

  it('gives store-wide summary counts for the tabs (available = quantity - reserved)', async () => {
    const { service } = make();
    const res = await service.findAll('store-a', { search: 'dor' });
    expect(res.meta.summary).toEqual({ all: 4, outOfStock: 1, lowStock: 2, lowStockThreshold: LOW_STOCK_THRESHOLD });
  });

  it('filters by out / low availability and searches product, variant and SKU', async () => {
    const { service } = make();
    expect((await service.findAll('store-a', { stock: 'out' })).data.map((r: any) => r.productVariant.sku)).toEqual(['CLS-1']);
    expect((await service.findAll('store-a', { stock: 'low' })).data.map((r: any) => r.productVariant.sku)).toEqual(['CLS-10', 'DOR-500']);
    expect((await service.findAll('store-a', { search: 'classic' })).meta.total).toBe(2);
    expect((await service.findAll('store-a', { search: 'tuk-1' })).data.map((r: any) => r.productVariant.sku)).toEqual(['TUK-1']);
    expect((await service.findAll('store-a', { search: '500' })).data.map((r: any) => r.productVariant.sku)).toEqual(['DOR-500']);
  });

  it('pages the filtered rows', async () => {
    const { service } = make();
    const res = await service.findAll('store-a', { page: 2, limit: 3 });
    expect(res.data.map((r: any) => r.productVariant.sku)).toEqual(['TUK-1']);
    expect(res.meta).toMatchObject({ total: 4, page: 2, limit: 3, totalPages: 2 });
  });
});
