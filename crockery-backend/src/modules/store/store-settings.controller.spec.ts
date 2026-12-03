import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { StoreSettingsController } from './store-settings.controller';

const reflector = new Reflector();
const proto = StoreSettingsController.prototype;

function canRun(
  handler: (...args: any[]) => any,
  user: { role: string; storeRole?: StoreRole },
) {
  const guard = new StoreRoleGuard(reflector);
  const ctx: any = {
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({
        user: { id: 'u1', role: user.role },
        storeMembership: user.storeRole
          ? { storeRole: user.storeRole }
          : undefined,
      }),
    }),
  };
  try {
    return guard.canActivate(ctx);
  } catch (e) {
    if (e instanceof ForbiddenException || e instanceof UnauthorizedException) return false;
    throw e;
  }
}

describe('StoreSettingsController - guards, routes & roles', () => {
  it('runs the normal tenant guards (JWT, store-context, store-membership) on every route — never PlatformAdminGuard alone', () => {
    expect(Reflect.getMetadata('__guards__', StoreSettingsController)).toEqual([
      JwtGuard,
      StoreContextGuard,
      StoreMemberGuard,
    ]);
  });

  it('is mounted under the store-scoped settings path, storeId from the URL only', () => {
    expect(Reflect.getMetadata('path', StoreSettingsController)).toBe(
      'stores/:storeId/settings',
    );
  });

  it('GET carries no additional role restriction (any store member can read)', () => {
    expect(reflector.get(STORE_ROLES_KEY, proto.findOne)).toBeUndefined();
    expect(Reflect.getMetadata('__guards__', proto.findOne)).toBeUndefined();
  });

  it('PATCH is marked OWNER/ADMIN only, guarded by StoreRoleGuard', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, proto.update)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
    expect(Reflect.getMetadata('__guards__', proto.update)).toEqual([
      StoreRoleGuard,
    ]);
  });

  it('A/C. OWNER and STAFF can both pass GET (no StoreRoleGuard sits in front of it)', () => {
    // GET has no @StoreRoles/@UseGuards(StoreRoleGuard) at all — StoreMemberGuard alone (any
    // membership) authorizes it, which is exercised by that guard's own spec, not here.
    expect(reflector.get(STORE_ROLES_KEY, proto.findOne)).toBeUndefined();
  });

  it('G. OWNER can PATCH', () => {
    expect(
      canRun(proto.update, { role: 'user', storeRole: StoreRole.OWNER }),
    ).toBe(true);
  });

  it('H. ADMIN can PATCH', () => {
    expect(
      canRun(proto.update, { role: 'user', storeRole: StoreRole.ADMIN }),
    ).toBe(true);
  });

  it('I. STAFF cannot PATCH', () => {
    expect(
      canRun(proto.update, { role: 'user', storeRole: StoreRole.STAFF }),
    ).toBe(false);
  });

  it('J. a platform SuperAdmin with no store membership cannot PATCH — no bypass', () => {
    expect(canRun(proto.update, { role: 'SuperAdmin' })).toBe(false);
  });

  it('J2. a platform SuperAdmin with a real STAFF membership is still denied PATCH, same as any STAFF member', () => {
    expect(
      canRun(proto.update, { role: 'SuperAdmin', storeRole: StoreRole.STAFF }),
    ).toBe(false);
  });

  it('J3. a platform SuperAdmin with a real OWNER membership can PATCH, evaluated by that role', () => {
    expect(
      canRun(proto.update, { role: 'SuperAdmin', storeRole: StoreRole.OWNER }),
    ).toBe(true);
  });
});
