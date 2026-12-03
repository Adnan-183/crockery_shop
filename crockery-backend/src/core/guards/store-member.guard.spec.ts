import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { StoreMemberGuard } from './store-member.guard';

function mockContext(store: any, user?: any) {
  const request: any = { store, user };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    request,
  } as any;
}

describe('StoreMemberGuard', () => {
  it('throws UnauthorizedException when there is no authenticated user', async () => {
    const prisma = { storeUser: { findUnique: jest.fn() } };
    const guard = new StoreMemberGuard(prisma as any);

    await expect(
      guard.canActivate(mockContext({ id: 'store-a' }, undefined)),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when store context was not resolved first', async () => {
    const prisma = { storeUser: { findUnique: jest.fn() } };
    const guard = new StoreMemberGuard(prisma as any);

    await expect(
      guard.canActivate(mockContext(undefined, { id: 'u1', role: 'user' })),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('allows the OWNER of the store and attaches the membership', async () => {
    const membership = { storeId: 'store-a', userId: 'owner1', storeRole: 'OWNER' };
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(membership) } };
    const guard = new StoreMemberGuard(prisma as any);

    const ctx = mockContext({ id: 'store-a' }, { id: 'owner1', role: 'user' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.request.storeMembership).toEqual(membership);
    expect(prisma.storeUser.findUnique).toHaveBeenCalledWith({
      where: { storeId_userId: { storeId: 'store-a', userId: 'owner1' } },
    });
  });

  it('rejects the OWNER of store A when accessing store B without membership there', async () => {
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(null) } };
    const guard = new StoreMemberGuard(prisma as any);

    await expect(
      guard.canActivate(mockContext({ id: 'store-b' }, { id: 'owner-of-a', role: 'user' })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws ForbiddenException for a non-member', async () => {
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(null) } };
    const guard = new StoreMemberGuard(prisma as any);

    await expect(
      guard.canActivate(mockContext({ id: 'store-a' }, { id: 'stranger', role: 'user' })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows an ADMIN member and attaches the membership', async () => {
    const membership = { storeId: 'store-a', userId: 'admin1', storeRole: 'ADMIN' };
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(membership) } };
    const guard = new StoreMemberGuard(prisma as any);

    const ctx = mockContext({ id: 'store-a' }, { id: 'admin1', role: 'user' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.request.storeMembership).toEqual(membership);
  });

  it('allows a STAFF member and attaches the membership', async () => {
    const membership = { storeId: 'store-a', userId: 'staff1', storeRole: 'STAFF' };
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(membership) } };
    const guard = new StoreMemberGuard(prisma as any);

    const ctx = mockContext({ id: 'store-a' }, { id: 'staff1', role: 'user' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.request.storeMembership).toEqual(membership);
  });

  // Platform SuperAdmin status is a separate authorization domain from
  // merchant Store operations. It must never substitute for, or bypass,
  // an explicit StoreUser membership check.
  it('denies a Platform SuperAdmin with no StoreUser membership for this store', async () => {
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(null) } };
    const guard = new StoreMemberGuard(prisma as any);

    const ctx = mockContext({ id: 'store-a' }, { id: 'admin1', role: 'SuperAdmin' });
    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    expect(prisma.storeUser.findUnique).toHaveBeenCalledWith({
      where: { storeId_userId: { storeId: 'store-a', userId: 'admin1' } },
    });
  });

  it('allows a Platform SuperAdmin who also holds a real StoreUser membership', async () => {
    const membership = { storeId: 'store-a', userId: 'admin1', storeRole: 'OWNER' };
    const prisma = { storeUser: { findUnique: jest.fn().mockResolvedValue(membership) } };
    const guard = new StoreMemberGuard(prisma as any);

    const ctx = mockContext({ id: 'store-a' }, { id: 'admin1', role: 'SuperAdmin' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(ctx.request.storeMembership).toEqual(membership);
  });
});
