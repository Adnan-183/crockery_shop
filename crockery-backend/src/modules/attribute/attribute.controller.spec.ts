import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import { AttributeController } from './attribute.controller';

describe('AttributeController - role wiring', () => {
  const reflector = new Reflector();
  const controller = new AttributeController({} as any);

  it('requires OWNER or ADMIN to create/update/delete an Attribute (STAFF is blocked)', () => {
    for (const handler of [controller.create, controller.update, controller.remove]) {
      expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, handler)).toEqual([
        StoreRole.OWNER,
        StoreRole.ADMIN,
      ]);
    }
  });

  it('requires OWNER or ADMIN to add/update/remove an AttributeValue (STAFF is blocked)', () => {
    for (const handler of [
      controller.addValue,
      controller.updateValue,
      controller.removeValue,
    ]) {
      expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, handler)).toEqual([
        StoreRole.OWNER,
        StoreRole.ADMIN,
      ]);
    }
  });

  it('does not restrict reading attributes by store role (STAFF can read)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.findAll)).toBeUndefined();
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.findOne)).toBeUndefined();
  });
});
