import { NotFoundException } from '@nestjs/common';
import { StoreSettingsService } from './store-settings.service';
import { activePreorderDate } from './preorder';

function makePrisma(overrides: any = {}) {
  return {
    storeSettings: {
      findUnique: jest.fn(),
      update: jest.fn(),
      ...overrides,
    },
    // Present so a test can assert the service never touches these, no
    // matter what happens — proving A9's "currency never converts prices"
    // requirement at the persistence layer, not just by inspection.
    product: { findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    productVariant: {
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    order: { findMany: jest.fn(), update: jest.fn() },
  };
}

const ROW = { storeId: 'store-a', currency: 'PKR', timezone: 'Asia/Karachi' };

describe('StoreSettingsService', () => {
  describe('findOne', () => {
    it('K. scopes strictly by the storeId it was given (no other criteria)', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
      });
      const service = new StoreSettingsService(prisma as any);

      await service.findOne('store-a');

      expect(prisma.storeSettings.findUnique).toHaveBeenCalledWith({
        where: { storeId: 'store-a' },
        select: { storeId: true, currency: true, timezone: true, preorderShipsFrom: true, advancePaymentPercent: true, advancePaymentAccounts: true },
      });
    });

    it('AA. returns the small {storeId, currency, timezone} shape, wrapped in {message, data}', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
      });
      const service = new StoreSettingsService(prisma as any);

      const result = await service.findOne('store-a');

      expect(result).toEqual({
        message: 'Store settings retrieved successfully',
        data: { storeId: 'store-a', currency: 'PKR', timezone: 'Asia/Karachi' },
      });
    });

    it('AC. a store with no settings row is a 404, not a silently created one', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(null),
      });
      const service = new StoreSettingsService(prisma as any);

      await expect(service.findOne('store-a')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it("AB. a DIFFERENT store's settings are never returned: findUnique is keyed by the exact storeId, never a broader query", async () => {
      const prisma = makePrisma({
        findUnique: jest.fn(async ({ where }: any) =>
          where.storeId === 'store-a' ? ROW : null,
        ),
      });
      const service = new StoreSettingsService(prisma as any);

      await expect(service.findOne('store-b')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.findOne('store-a')).resolves.toMatchObject({
        data: { storeId: 'store-a' },
      });
    });
  });

  describe('update', () => {
    it('404s before ever calling update, when the store has no settings row', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(null),
      });
      const service = new StoreSettingsService(prisma as any);

      await expect(
        service.update('store-a', { currency: 'USD' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.storeSettings.update).not.toHaveBeenCalled();
    });

    it('W. a currency-only PATCH leaves timezone untouched (passed through as undefined)', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest.fn().mockResolvedValue({ ...ROW, currency: 'USD' }),
      });
      const service = new StoreSettingsService(prisma as any);

      await service.update('store-a', { currency: 'USD' });

      expect(prisma.storeSettings.update).toHaveBeenCalledWith({
        where: { storeId: 'store-a' },
        data: { currency: 'USD', timezone: undefined, preorderShipsFrom: undefined, advancePaymentPercent: undefined, advancePaymentAccounts: undefined },
        select: { storeId: true, currency: true, timezone: true, preorderShipsFrom: true, advancePaymentPercent: true, advancePaymentAccounts: true },
      });
    });

    it('X. a timezone-only PATCH leaves currency untouched (passed through as undefined)', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest
          .fn()
          .mockResolvedValue({ ...ROW, timezone: 'Europe/London' }),
      });
      const service = new StoreSettingsService(prisma as any);

      await service.update('store-a', { timezone: 'Europe/London' });

      expect(prisma.storeSettings.update).toHaveBeenCalledWith({
        where: { storeId: 'store-a' },
        data: { currency: undefined, timezone: 'Europe/London', preorderShipsFrom: undefined, advancePaymentPercent: undefined, advancePaymentAccounts: undefined },
        select: { storeId: true, currency: true, timezone: true, preorderShipsFrom: true, advancePaymentPercent: true, advancePaymentAccounts: true },
      });
    });

    it('an empty PATCH is a valid no-op: still calls update with both fields undefined, returning the row unchanged', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest.fn().mockResolvedValue(ROW),
      });
      const service = new StoreSettingsService(prisma as any);

      const result = await service.update('store-a', {});

      expect(prisma.storeSettings.update).toHaveBeenCalledWith({
        where: { storeId: 'store-a' },
        data: { currency: undefined, timezone: undefined, preorderShipsFrom: undefined, advancePaymentPercent: undefined, advancePaymentAccounts: undefined },
        select: { storeId: true, currency: true, timezone: true, preorderShipsFrom: true, advancePaymentPercent: true, advancePaymentAccounts: true },
      });
      expect(result.data).toEqual(ROW);
    });

    it('K. update is scoped by the exact storeId given; never a body-supplied one (the DTO has no such field to begin with)', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest.fn().mockResolvedValue(ROW),
      });
      const service = new StoreSettingsService(prisma as any);

      await service.update('store-a', { currency: 'USD' });

      expect(prisma.storeSettings.update.mock.calls[0][0].where).toEqual({
        storeId: 'store-a',
      });
    });

    it('AA. PATCH returns the same {storeId, currency, timezone} shape as GET', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest.fn().mockResolvedValue({ ...ROW, currency: 'USD' }),
      });
      const service = new StoreSettingsService(prisma as any);

      const result = await service.update('store-a', { currency: 'USD' });

      expect(result).toEqual({
        message: 'Store settings updated successfully',
        data: { storeId: 'store-a', currency: 'USD', timezone: 'Asia/Karachi' },
      });
    });

    it('Y/Z. never touches Product, ProductVariant or Order rows, whatever currency is set', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest.fn().mockResolvedValue({ ...ROW, currency: 'USD' }),
      });
      const service = new StoreSettingsService(prisma as any);

      await service.update('store-a', { currency: 'USD' });

      expect(prisma.product.findMany).not.toHaveBeenCalled();
      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(prisma.product.updateMany).not.toHaveBeenCalled();
      expect(prisma.productVariant.findMany).not.toHaveBeenCalled();
      expect(prisma.productVariant.update).not.toHaveBeenCalled();
      expect(prisma.productVariant.updateMany).not.toHaveBeenCalled();
      expect(prisma.order.findMany).not.toHaveBeenCalled();
      expect(prisma.order.update).not.toHaveBeenCalled();
    });

    it('does not wrap the write in a transaction (a single-row update needs none)', async () => {
      const prisma = makePrisma({
        findUnique: jest.fn().mockResolvedValue(ROW),
        update: jest.fn().mockResolvedValue(ROW),
      });
      const service = new StoreSettingsService(prisma as any);

      await service.update('store-a', { currency: 'USD' });

      expect((prisma as any).$transaction).toBeUndefined();
    });
  });
});

describe('activePreorderDate', () => {
  const now = new Date('2026-10-21T00:00:00Z');
  it('returns the date only while it is in the future', () => {
    const future = new Date('2027-02-09T19:00:00Z');
    expect(activePreorderDate({ preorderShipsFrom: future }, now)).toBe(future);
    expect(activePreorderDate({ preorderShipsFrom: new Date('2026-01-01T00:00:00Z') }, now)).toBeNull();
    expect(activePreorderDate({ preorderShipsFrom: null }, now)).toBeNull();
    expect(activePreorderDate(null, now)).toBeNull();
  });
});

describe('StoreSettingsService advance payment', () => {
  const current = { storeId: 'store-a', currency: 'PKR', timezone: 'Asia/Karachi', preorderShipsFrom: null, advancePaymentPercent: null, advancePaymentAccounts: null };
  const make = () => {
    const prisma = { storeSettings: { findUnique: jest.fn().mockResolvedValue(current), update: jest.fn().mockResolvedValue(current) } };
    return { prisma, service: new StoreSettingsService(prisma as any) };
  };
  it('refuses a percent when the store has no account to receive it', async () => {
    const { prisma, service } = make();
    await expect(service.update('store-a', { advancePaymentPercent: 20 })).rejects.toThrow('Add at least one payment account');
    expect(prisma.storeSettings.update).not.toHaveBeenCalled();
  });
  it('accepts a percent together with an account, and null switches it off', async () => {
    const { prisma, service } = make();
    const accounts = [{ method: 'JAZZCASH' as const, accountTitle: 'Basant Kites', accountNumber: '03001234567' }];
    await service.update('store-a', { advancePaymentPercent: 20, advancePaymentAccounts: accounts });
    expect(prisma.storeSettings.update.mock.calls[0][0].data).toMatchObject({ advancePaymentPercent: 20, advancePaymentAccounts: accounts });
    await service.update('store-a', { advancePaymentPercent: null });
    expect(prisma.storeSettings.update.mock.calls[1][0].data.advancePaymentPercent).toBeNull();
  });
});
