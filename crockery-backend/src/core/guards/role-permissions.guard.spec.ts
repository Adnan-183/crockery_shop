import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtGuard } from './jwt.guard';
import { RolePermissionGuard } from './role-permissions.guard';
import { PermissionController } from '../../modules/permission/permission.controller';
import { RoleController } from '../../modules/role/role.controller';
import { RoleService } from '../../modules/role/role.service';

/** Platform permissions: a role is granted exactly the permissions linked to it. */
function roleServiceWith(grants: Record<string, string[]>) {
  const prisma: any = {
    permission: {
      findMany: jest.fn(async ({ where }: any) =>
        (grants[where.roles.some.id] ?? []).map((name) => ({ name })),
      ),
    },
  };
  return new RoleService(prisma);
}

function run(
  guard: RolePermissionGuard,
  handler: (...args: any[]) => unknown,
  user?: object,
) {
  const ctx: any = {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
  return guard.canActivate(ctx);
}

describe('RolePermissionGuard', () => {
  const service = roleServiceWith({
    'role-manager': ['create_role', 'read_role'],
    'role-user': ['read_product', 'create_order'],
  });
  const guard = new RolePermissionGuard(new Reflector(), service);
  const create = RoleController.prototype.createRole;
  jest.spyOn(console, 'log').mockImplementation(() => undefined);

  it('allows a role that holds every required permission', async () => {
    await expect(
      run(guard, create, { roleId: 'role-manager', role: 'manager' }),
    ).resolves.toBe(true);
  });

  it('refuses a role missing the permission (an ordinary shopper cannot create roles)', async () => {
    await expect(
      run(guard, create, { roleId: 'role-user', role: 'user' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses a request without a resolved user or role', async () => {
    await expect(run(guard, create, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(run(guard, create, { role: 'user' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('lets the platform SuperAdmin through without a lookup', async () => {
    const spy = jest.spyOn(service, 'hasPermissions');
    await expect(
      run(guard, create, { roleId: 'any', role: 'SuperAdmin' }),
    ).resolves.toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it('every role and permission route requires a login and a named permission', () => {
    for (const controller of [RoleController, PermissionController]) {
      const proto = controller.prototype as unknown as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        if (name === 'constructor') continue;
        const handler = proto[name] as (...args: unknown[]) => unknown;
        expect(Reflect.getMetadata('__guards__', handler)).toEqual([
          JwtGuard,
          RolePermissionGuard,
        ]);
        expect(
          new Reflector().get<string[]>('permissions', handler)?.length,
        ).toBeGreaterThan(0);
      }
    }
  });
});

describe('RoleService rules', () => {
  it('nobody can delete their own role', async () => {
    const prisma: any = {
      role: {
        findUnique: jest.fn(async () => ({ id: 'r1' })),
        delete: jest.fn(),
      },
    };
    await expect(
      new RoleService(prisma).deleteRole('r1', { roleId: 'r1' }),
    ).rejects.toThrow(/own role/);
    expect(prisma.role.delete).not.toHaveBeenCalled();
  });

  it('a role cannot be created with unknown permissions', async () => {
    const prisma: any = {
      role: { findUnique: jest.fn(async () => null), create: jest.fn() },
      permission: { findMany: jest.fn(async () => [{ id: 'p1' }]) },
    };
    await expect(
      new RoleService(prisma).createRole({
        name: 'Editor',
        permissionIds: ['p1', 'p-missing'],
      }),
    ).rejects.toThrow(/p-missing/);
    expect(prisma.role.create).not.toHaveBeenCalled();
  });
});
