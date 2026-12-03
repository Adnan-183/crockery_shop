import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { StoreContextGuard } from './store-context.guard';

function mockContext(params: any, body: any, user?: any) {
  const request: any = { params, body, user };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    request,
  } as any;
}

describe('StoreContextGuard', () => {
  it('rejects when storeId route param is missing', async () => {
    const prisma = { store: { findUnique: jest.fn() } };
    const guard = new StoreContextGuard(prisma as any);

    await expect(guard.canActivate(mockContext({}, {}))).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.store.findUnique).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when the store does not exist', async () => {
    const prisma = { store: { findUnique: jest.fn().mockResolvedValue(null) } };
    const guard = new StoreContextGuard(prisma as any);

    await expect(
      guard.canActivate(mockContext({ storeId: 'store-a' }, {})),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects an inactive store for a normal store user', async () => {
    const prisma = {
      store: {
        findUnique: jest.fn().mockResolvedValue({ id: 'store-a', isActive: false }),
      },
    };
    const guard = new StoreContextGuard(prisma as any);

    await expect(
      guard.canActivate(
        mockContext({ storeId: 'store-a' }, {}, { id: 'u1', role: 'user' }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows a SuperAdmin to bypass the inactive-store rejection', async () => {
    const prisma = {
      store: {
        findUnique: jest.fn().mockResolvedValue({ id: 'store-a', isActive: false }),
      },
    };
    const guard = new StoreContextGuard(prisma as any);

    const ctx = mockContext(
      { storeId: 'store-a' },
      {},
      { id: 'admin1', role: 'SuperAdmin' },
    );
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.request.store).toEqual({ id: 'store-a', isActive: false });
  });

  it('resolves storeId only from route params, never from the request body', async () => {
    const prisma = {
      store: { findUnique: jest.fn().mockResolvedValue({ id: 'store-a', isActive: true }) },
    };
    const guard = new StoreContextGuard(prisma as any);

    const ctx = mockContext(
      { storeId: 'store-a' },
      { storeId: 'store-b-spoofed' },
      { id: 'u1', role: 'user' },
    );
    await guard.canActivate(ctx);

    expect(prisma.store.findUnique).toHaveBeenCalledWith({
      where: { id: 'store-a' },
    });
    expect(ctx.request.store.id).toBe('store-a');
  });
});
