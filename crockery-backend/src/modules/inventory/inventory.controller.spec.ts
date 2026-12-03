import { Reflector } from '@nestjs/core';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';
import { InventoryController } from './inventory.controller';

describe('InventoryController - role wiring', () => {
  const reflector = new Reflector();
  const controller = new InventoryController({} as any);

  it('requires OWNER or ADMIN to adjust stock (STAFF is blocked)', () => {
    expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, controller.adjust)).toEqual([
      StoreRole.OWNER,
      StoreRole.ADMIN,
    ]);
  });

  it('lets any store member, including STAFF, read inventory and movements', () => {
    for (const handler of [controller.findAll, controller.findOne, controller.listMovements]) {
      expect(reflector.get<StoreRole[]>(STORE_ROLES_KEY, handler)).toBeUndefined();
    }
  });
});
