import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { StoreRoleGuard } from './store-role.guard';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';

function mockContext(storeMembership: any, user?: any) {
  const request: any = { storeMembership, user };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
  } as any;
}

function guardWithRoles(roles: StoreRole[] | undefined) {
  const reflector = { get: jest.fn().mockReturnValue(roles) } as unknown as Reflector;
  return new StoreRoleGuard(reflector);
}

describe('StoreRoleGuard', () => {
  it('allows the request through when no @StoreRoles metadata is set', () => {
    const guard = guardWithRoles(undefined);
    expect(guard.canActivate(mockContext(undefined, { role: 'user' }))).toBe(true);
  });

  it('denies an ADMIN performing an OWNER-only action', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext({ storeRole: StoreRole.ADMIN }, { id: 'admin1', role: 'user' });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('denies STAFF performing an OWNER-only action', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext({ storeRole: StoreRole.STAFF }, { id: 'staff1', role: 'user' });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('allows the OWNER to perform an OWNER-only action', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext({ storeRole: StoreRole.OWNER }, { id: 'owner1', role: 'user' });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows the ADMIN when ADMIN is permitted', () => {
    const guard = guardWithRoles([StoreRole.OWNER, StoreRole.ADMIN]);
    const ctx = mockContext({ storeRole: StoreRole.ADMIN }, { id: 'admin1', role: 'user' });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('throws UnauthorizedException when membership was never resolved', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext(undefined, { id: 'u1', role: 'user' });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  // Platform SuperAdmin status is a separate authorization domain from
  // merchant Store operations. It must never substitute for a StoreRole.
  it('throws UnauthorizedException for a Platform SuperAdmin with no resolved membership (same as any other user)', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext(undefined, { id: 'admin1', role: 'SuperAdmin' });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('evaluates a Platform SuperAdmin strictly by their real StoreUser role: OWNER membership passes an OWNER-gated action', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext({ storeRole: StoreRole.OWNER }, { id: 'admin1', role: 'SuperAdmin' });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('evaluates a Platform SuperAdmin strictly by their real StoreUser role: STAFF membership fails an OWNER-gated action (no SuperAdmin override)', () => {
    const guard = guardWithRoles([StoreRole.OWNER]);
    const ctx = mockContext({ storeRole: StoreRole.STAFF }, { id: 'admin1', role: 'SuperAdmin' });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
