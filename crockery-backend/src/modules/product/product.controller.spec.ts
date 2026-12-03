import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import { ProductController } from './product.controller';

describe('ProductController - role wiring', () => {
  const reflector = new Reflector();
  const controller = new ProductController({} as any);

  it('requires OWNER or ADMIN to create a product (STAFF is blocked)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.create)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
  });

  it('requires OWNER or ADMIN to update/delete a product (STAFF is blocked)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.update)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.remove)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
  });

  it('requires OWNER or ADMIN to add/update/remove a variant (STAFF is blocked)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.addVariant)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.updateVariant)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.removeVariant)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
  });

  it('does not restrict reading products by store role (any member, including STAFF, can read)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.findAll)).toBeUndefined();
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.findOne)).toBeUndefined();
  });
});
