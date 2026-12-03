import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtGuard, PlatformAdminGuard, StoreContextGuard } from '../../core/guards';
import { StoreOwnerController } from './store-owner.controller';

function canActivatePlatformAdmin(user: { role: string } | undefined) {
  const guard = new PlatformAdminGuard();
  const ctx: any = {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
  return guard.canActivate(ctx);
}

/**
 * This is platform-only onboarding: it must never rely on Store-membership
 * guards (StoreMemberGuard/StoreRoleGuard) the way StoreMemberController
 * does, since the whole point is to grant the *first* membership.
 */
describe('StoreOwnerController - platform-admin-only wiring', () => {
  it('B/C/D: is guarded by JwtGuard + PlatformAdminGuard + StoreContextGuard at the class level, not a merchant-reachable Store guard', () => {
    const guards = Reflect.getMetadata('__guards__', StoreOwnerController);
    expect(guards).toContain(JwtGuard);
    expect(guards).toContain(PlatformAdminGuard);
    expect(guards).toContain(StoreContextGuard);
  });

  it('carries no route-level guard override on the OWNER-assignment handler', () => {
    expect(
      Reflect.getMetadata('__guards__', StoreOwnerController.prototype.assignOwner),
    ).toBeUndefined();
  });

  it('is mounted at stores/:storeId/owner, taking storeId only from the route', () => {
    expect(Reflect.getMetadata('path', StoreOwnerController)).toBe('stores/:storeId/owner');
  });

  it('the OWNER-assignment handler never receives the calling user, so the caller cannot get itself StoreAccess as a side effect', () => {
    // assignOwner(@GetStore() store, @Body() dto) — two params, neither is @GetUser().
    expect(StoreOwnerController.prototype.assignOwner.length).toBe(2);
  });
});

describe('PlatformAdminGuard - authorization matrix for platform-admin-only endpoints', () => {
  it('A: a Platform SuperAdmin passes', () => {
    expect(canActivatePlatformAdmin({ role: 'SuperAdmin' })).toBe(true);
  });

  it('B/C/D: a Store OWNER/ADMIN/STAFF (all just platform role "user") is rejected with 403', () => {
    expect(() => canActivatePlatformAdmin({ role: 'user' })).toThrow(ForbiddenException);
  });

  it('E: an unauthenticated caller is rejected with 401', () => {
    expect(() => canActivatePlatformAdmin(undefined)).toThrow(UnauthorizedException);
  });
});
