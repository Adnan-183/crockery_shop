import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import { CategoryController } from './category.controller';

describe('CategoryController - role wiring', () => {
  const reflector = new Reflector();
  const controller = new CategoryController({} as any);

  it('requires OWNER or ADMIN to create a category (STAFF is blocked)', () => {
    const roles = reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.create);
    expect(roles).toEqual([StoreRole.OWNER, StoreRole.ADMIN]);
  });

  it('requires OWNER or ADMIN to update a category (STAFF is blocked)', () => {
    const roles = reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.update);
    expect(roles).toEqual([StoreRole.OWNER, StoreRole.ADMIN]);
  });

  it('requires OWNER or ADMIN to delete a category (STAFF is blocked)', () => {
    const roles = reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.remove);
    expect(roles).toEqual([StoreRole.OWNER, StoreRole.ADMIN]);
  });

  it('does not restrict reading categories by store role (any member, including STAFF, can read)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.findAll)).toBeUndefined();
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.findOne)).toBeUndefined();
  });
});
