import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import { JwtGuard, StoreContextGuard, StoreMemberGuard, StoreRoleGuard } from '../../core/guards';
import { CustomerAddressController } from './customer-address.controller';
import { CustomerController } from './customer.controller';

const reflector = new Reflector();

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

const customerProto = CustomerController.prototype;
const addressProto = CustomerAddressController.prototype;
const writes = [customerProto.create, customerProto.update, addressProto.create, addressProto.update, addressProto.remove];
const reads = [customerProto.findAll, customerProto.findOne, addressProto.findAll];

describe('Customer controllers - guards, routes & roles', () => {
  it('run the JWT, store-context and store-membership guards on every route', () => {
    for (const controller of [CustomerController, CustomerAddressController]) {
      expect(Reflect.getMetadata('__guards__', controller)).toEqual([JwtGuard, StoreContextGuard, StoreMemberGuard]);
    }
  });

  it('are mounted under store-scoped paths', () => {
    expect(Reflect.getMetadata('path', CustomerController)).toBe('stores/:storeId/customers');
    expect(Reflect.getMetadata('path', CustomerAddressController)).toBe('stores/:storeId/customers/:customerId/addresses');
  });

  it('expose no hard-delete endpoint for customers', () => {
    expect((customerProto as any).remove).toBeUndefined();
    expect((customerProto as any).delete).toBeUndefined();
  });

  it('mark every write handler OWNER/ADMIN only', () => {
    for (const handler of writes) {
      expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, handler)).toEqual([StoreRole.OWNER, StoreRole.ADMIN]);
      expect(Reflect.getMetadata('__guards__', handler)).toEqual([StoreRoleGuard]);
    }
  });

  it('Q. OWNER can write', () => {
    for (const handler of writes) expect(canRun(handler, StoreRole.OWNER)).toBe(true);
  });

  it('R. ADMIN can write', () => {
    for (const handler of writes) expect(canRun(handler, StoreRole.ADMIN)).toBe(true);
  });

  it('S. STAFF can read customers and addresses', () => {
    for (const handler of reads) {
      expect(reflector.get(STORE_ROLES_KEY, handler)).toBeUndefined();
      expect(canRun(handler, StoreRole.STAFF)).toBe(true);
    }
  });

  it('T. STAFF cannot write', () => {
    for (const handler of writes) expect(canRun(handler, StoreRole.STAFF)).toBe(false);
  });
});
