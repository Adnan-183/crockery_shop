import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import { JwtGuard, StoreContextGuard, StoreMemberGuard, StoreRoleGuard } from '../../core/guards';
import { ProductMediaController } from './product-media.controller';

const reflector = new Reflector();
const controller = new ProductMediaController({} as any);
const proto = ProductMediaController.prototype;

function canRun(handler: (...args: any[]) => any, storeRole: StoreRole) {
  const guard = new StoreRoleGuard(reflector);
  const ctx: any = {
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({ storeMembership: { storeRole }, user: { id: 'u1', role: 'user' } }),
    }),
  };
  try {
    return guard.canActivate(ctx);
  } catch (e) {
    if (e instanceof ForbiddenException) return false;
    throw e;
  }
}

describe('ProductMediaController - guards & role wiring', () => {
  it('runs the JWT, store-context and store-membership guards on every route', () => {
    const guards = Reflect.getMetadata('__guards__', ProductMediaController);
    expect(guards).toEqual([JwtGuard, StoreContextGuard, StoreMemberGuard]);
  });

  it('is mounted under the store-scoped product path', () => {
    expect(Reflect.getMetadata('path', ProductMediaController)).toBe(
      'stores/:storeId/products/:productId/media',
    );
  });

  it('marks all mutation handlers OWNER/ADMIN only', () => {
    for (const handler of [proto.create, proto.update, proto.remove]) {
      expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, handler)).toEqual([
        StoreRole.OWNER,
        StoreRole.ADMIN,
      ]);
      expect(Reflect.getMetadata('__guards__', handler)).toEqual([StoreRoleGuard]);
    }
  });

  it('I. OWNER can mutate media', () => {
    for (const h of [proto.create, proto.update, proto.remove]) {
      expect(canRun(h, StoreRole.OWNER)).toBe(true);
    }
  });

  it('J. ADMIN can mutate media', () => {
    for (const h of [proto.create, proto.update, proto.remove]) {
      expect(canRun(h, StoreRole.ADMIN)).toBe(true);
    }
  });

  it('K. STAFF can read media', () => {
    expect(reflector.get(STORE_ROLES_KEY, proto.findAll)).toBeUndefined();
    expect(canRun(proto.findAll, StoreRole.STAFF)).toBe(true);
    expect(controller.findAll).toBeDefined();
  });

  it('L. STAFF cannot mutate media', () => {
    for (const h of [proto.create, proto.update, proto.remove]) {
      expect(canRun(h, StoreRole.STAFF)).toBe(false);
    }
  });
});
