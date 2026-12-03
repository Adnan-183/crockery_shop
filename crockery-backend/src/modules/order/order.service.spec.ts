import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { InventoryService } from '../inventory/inventory.service';

function decimal(n: number) {
  return { toNumber: () => n } as any;
}

function makeCart(overrides: any = {}) {
  return {
    id: 'cart-1',
    userId: 'user-1',
    user: { email: 'user@example.com', firstName: 'A', lastName: 'B' },
    items: [
      {
        productVariantId: 'variant-1',
        quantity: 2,
        productVariant: {
          id: 'variant-1',
          storeId: 'store-a',
          name: 'Red',
          sku: 'SKU-A',
          price: decimal(100),
          discount: decimal(0),
        },
      },
    ],
    ...overrides,
  };
}

function makeTx(inventoryQuantity = 10) {
  return {
    productVariant: {
      findUnique: jest
        .fn()
        .mockResolvedValue({
          stock: inventoryQuantity,
          name: 'Red',
          storeId: 'store-a',
        }),
      update: jest.fn().mockResolvedValue({}),
    },
    inventory: {
      findUnique: jest
        .fn()
        .mockResolvedValue({
          quantity: inventoryQuantity,
          reservedQuantity: 0,
        }),
      findFirst: jest
        .fn()
        .mockResolvedValue({
          id: 'inv-1',
          quantity: inventoryQuantity,
          reservedQuantity: 0,
        }),
      update: jest.fn().mockResolvedValue({}),
    },
    inventoryMovement: {
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $executeRaw: jest.fn().mockResolvedValue(1),
    order: {
      create: jest.fn().mockResolvedValue({ id: 'order-1' }),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        id: 'order-1',
        createdAt: new Date(),
        totalAmount: decimal(200),
        user: { email: 'user@example.com', firstName: 'A', lastName: 'B' },
        orderItems: [{ productName: 'Red', quantity: 2, price: decimal(100) }],
        payments: {},
      }),
    },
    orderItem: { create: jest.fn().mockResolvedValue({}) },
    payment: {
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    cartItem: { deleteMany: jest.fn().mockResolvedValue({}) },
  };
}

function makeService(tx: any) {
  const prisma = { $transaction: jest.fn((cb: any) => cb(tx)) };
  const mailService = {
    sendOrderConfirmationEmail: jest.fn().mockResolvedValue(undefined),
    sendCompleteOrderReminderMail: jest.fn().mockResolvedValue(undefined),
  };
  const inventoryService = new InventoryService(prisma as any);
  const service = new OrderService(
    prisma as any,
    mailService as any,
    inventoryService,
  );
  return { service, prisma, mailService };
}

describe('OrderService.create - OrderItem <-> ProductVariant identity', () => {
  it('rejects a guest cart before entering legacy order processing', async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    jest
      .spyOn(service, 'checkCartExists')
      .mockResolvedValue(makeCart({ userId: null, user: null }) as any);

    await expect(service.create({ cartId: 'guest-cart' }, 'user-1')).rejects.toThrow(
      'Guest cart checkout is not implemented in this phase',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('stores productVariantId directly from the CartItem and keeps the sku snapshot', async () => {
    const tx = makeTx();
    const { service } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await service.create({ cartId: 'cart-1' }, 'user-1');

    expect(tx.orderItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        productVariantId: 'variant-1',
        sku: 'SKU-A',
        productName: 'Red',
      }),
    });
  });
});

describe('OrderService.create - inventory decrement', () => {
  it('decreases Inventory atomically and records a SALE movement referencing the order', async () => {
    const tx = makeTx(10);
    const { service } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await service.create({ cartId: 'cart-1' }, 'user-1');

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        storeId: 'store-a',
        inventoryId: 'inv-1',
        type: 'SALE',
        quantity: -2,
        previousQuantity: 10,
        newQuantity: 8,
        referenceType: 'ORDER',
        referenceId: 'order-1',
      }),
    });
  });

  it('keeps legacy ProductVariant.stock synchronized with Inventory.quantity', async () => {
    const tx = makeTx(10);
    const { service } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await service.create({ cartId: 'cart-1' }, 'user-1');

    expect(tx.productVariant.update).toHaveBeenCalledWith({
      where: { id: 'variant-1' },
      data: { stock: 8 },
    });
  });

  it('no longer mutates ProductVariant.stock via increment/decrement or updateMany', async () => {
    const tx = makeTx(10);
    const { service } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await service.create({ cartId: 'cart-1' }, 'user-1');

    for (const call of tx.productVariant.update.mock.calls) {
      expect(JSON.stringify(call[0].data)).not.toContain('decrement');
      expect(JSON.stringify(call[0].data)).not.toContain('increment');
    }
  });

  it('rolls the order back with a friendly error when the atomic decrement finds no available stock', async () => {
    const tx = makeTx(10);
    tx.$executeRaw.mockResolvedValue(0);
    const { service } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await expect(service.create({ cartId: 'cart-1' }, 'user-1')).rejects.toThrow(
      new BadRequestException('Insufficient stock for Red'),
    );
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('fails fast at the pre-check when available stock is already too low', async () => {
    const tx = makeTx(1);
    const { service } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await expect(service.create({ cartId: 'cart-1' }, 'user-1')).rejects.toThrow(
      BadRequestException,
    );
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});

const buyer = { id: 'user-1', role: 'user' };

describe('OrderService.create - cart ownership', () => {
  it("rejects another user's cart as not found without touching anything", async () => {
    const tx = makeTx();
    const { service, prisma } = makeService(tx);
    jest.spyOn(service, 'checkCartExists').mockResolvedValue(makeCart() as any);

    await expect(
      service.create({ cartId: 'cart-1' }, 'someone-else'),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('OrderService.confirmOrder - authorization and status guard (BI)', () => {
  function arrange(tx: any, order: any) {
    tx.payment.findUnique.mockResolvedValue({
      id: 'payment-1',
      attempts: 0,
      order: {
        id: 'order-1',
        userId: 'user-1',
        storeId: 'store-a',
        orderStatus: 'PENDING',
        orderItems: [],
        user: { email: 'user@example.com', firstName: 'A' },
        ...order,
      },
    });
    tx.payment.update.mockResolvedValue({ status: 'SUCCESS', attempts: 0 });
  }

  it("hides another user's payment as not found and changes nothing", async () => {
    const tx = makeTx();
    arrange(tx, {});
    const { service } = makeService(tx);

    await expect(
      service.confirmOrder('order-1', 'SUCCESS', { id: 'intruder', role: 'user' }),
    ).rejects.toThrow(NotFoundException);
    expect(tx.payment.update).not.toHaveBeenCalled();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('a store merchant who is not the buyer cannot confirm payment either', async () => {
    const tx = makeTx();
    arrange(tx, {});
    const { service } = makeService(tx);

    await expect(
      service.confirmOrder('order-1', 'SUCCESS', { id: 'store-owner', role: 'StoreOwner' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('lets the buyer confirm their own pending order, conditionally on PENDING', async () => {
    const tx = makeTx();
    arrange(tx, {});
    const { service } = makeService(tx);

    await service.confirmOrder('order-1', 'SUCCESS', buyer);
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', orderStatus: 'PENDING' },
      data: { orderStatus: 'PAID' },
    });
  });

  it('lets the platform SuperAdmin through explicitly', async () => {
    const tx = makeTx();
    arrange(tx, {});
    const { service } = makeService(tx);

    await service.confirmOrder('order-1', 'SUCCESS', { id: 'admin', role: 'SuperAdmin' });
    expect(tx.order.updateMany).toHaveBeenCalled();
  });

  it.each(['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED'])(
    'refuses to rewind a %s order through a payment callback',
    async (orderStatus) => {
      const tx = makeTx();
      arrange(tx, { orderStatus });
      const { service } = makeService(tx);

      await expect(
        service.confirmOrder('order-1', 'SUCCESS', buyer),
      ).rejects.toThrow(ConflictException);
      expect(tx.payment.update).not.toHaveBeenCalled();
    },
  );

  it('reports a concurrent status change as a conflict', async () => {
    const tx = makeTx();
    arrange(tx, {});
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    const { service } = makeService(tx);

    await expect(
      service.confirmOrder('order-1', 'SUCCESS', buyer),
    ).rejects.toThrow(ConflictException);
  });
});

describe('OrderService.confirmOrder - inventory restoration', () => {
  function makePayment(orderItems: any[]) {
    return {
      id: 'payment-1',
      attempts: 2,
      order: {
        id: 'order-1',
        userId: 'user-1',
        storeId: 'store-a',
        orderStatus: 'PENDING',
        orderItems,
        user: { email: 'user@example.com', firstName: 'A' },
      },
    };
  }

  function arrangeCancellation(tx: any, orderItems: any[], sales: any[] = []) {
    tx.payment.findUnique.mockResolvedValue(makePayment(orderItems));
    tx.payment.update.mockResolvedValue({
      id: 'payment-1',
      status: 'FAILED',
      attempts: 3,
    });
    tx.order.findUniqueOrThrow.mockResolvedValue({
      id: 'order-1',
      storeId: 'store-a',
      orderStatus: 'CANCELLED',
      orderItems,
      user: { email: 'user@example.com', firstName: 'A' },
    });
    tx.inventoryMovement.findMany.mockResolvedValue(sales);
  }

  const sale = (productVariantId: string, quantity: number) => ({
    referenceType: 'ORDER',
    referenceId: 'order-1',
    quantity: -quantity,
    inventory: { productVariantId },
  });

  it('cancels conditionally on PENDING and records the reason', async () => {
    const tx = makeTx(5);
    arrangeCancellation(tx, []);
    const { service } = makeService(tx);

    await service.confirmOrder('order-1', 'FAILED', buyer);

    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', orderStatus: 'PENDING' },
      data: expect.objectContaining({
        orderStatus: 'CANCELLED',
        cancellationReason: 'Payment failed 3 times',
        cancelledAt: expect.any(Date),
      }),
    });
  });

  it('restores Inventory using productVariantId and records one idempotent CANCELLATION movement', async () => {
    const tx = makeTx(5);
    arrangeCancellation(
      tx,
      [{ id: 'oi-1', sku: 'SKU-A', productVariantId: 'variant-a', quantity: 3 }],
      [sale('variant-a', 3)],
    );
    const { service } = makeService(tx);

    await service.confirmOrder('order-1', 'FAILED', buyer);

    expect(tx.inventory.findFirst).toHaveBeenCalledWith({
      where: { productVariantId: 'variant-a', storeId: 'store-a' },
    });
    expect(tx.inventory.update).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { quantity: { increment: 3 } },
    });
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'CANCELLATION',
        quantity: 3,
        previousQuantity: 5,
        newQuantity: 8,
        referenceType: 'ORDER_ITEM',
        referenceId: 'oi-1',
        idempotencyKey: 'ORDER_ITEM_CANCELLATION:oi-1',
      }),
    });
    expect(tx.productVariant.update).toHaveBeenCalledWith({
      where: { id: 'variant-a' },
      data: { stock: 8 },
    });
  });

  it('never locates a variant by sku: two items sharing a sku restore by their own productVariantId', async () => {
    const tx = makeTx(5);
    arrangeCancellation(
      tx,
      [
        { id: 'oi-1', sku: 'SKU-SHARED', productVariantId: 'variant-store-a', quantity: 1 },
        { id: 'oi-2', sku: 'SKU-SHARED', productVariantId: 'variant-other', quantity: 2 },
      ],
      [sale('variant-store-a', 1), sale('variant-other', 2)],
    );
    const { service } = makeService(tx);

    await service.confirmOrder('order-1', 'FAILED', buyer);

    const lookedUp = tx.inventory.findFirst.mock.calls.map(
      (c: any) => c[0].where.productVariantId,
    );
    expect(lookedUp).toEqual(['variant-store-a', 'variant-other']);
    for (const call of tx.inventory.findFirst.mock.calls) {
      expect(call[0].where).not.toHaveProperty('sku');
    }
  });

  it('skips items without a productVariantId or a SALE movement: no stock out of thin air', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const tx = makeTx(5);
    arrangeCancellation(tx, [
      { id: 'oi-legacy', sku: 'SKU-LEGACY', productVariantId: null, quantity: 5 },
      { id: 'oi-preledger', sku: 'SKU-OLD', productVariantId: 'variant-old', quantity: 2 },
    ]);
    const { service } = makeService(tx);

    await service.confirmOrder('order-1', 'FAILED', buyer);

    expect(tx.inventory.findFirst).not.toHaveBeenCalled();
    expect(tx.inventory.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('oi-legacy'));
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('oi-preledger'));

    warnSpy.mockRestore();
  });
});
