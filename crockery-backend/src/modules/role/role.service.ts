import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateRoleDto, UpdateRoleDto } from './dto';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '@prisma/client';
@Injectable()
export class RoleService {
  constructor(private prisma: PrismaService) {}

  async createRole(dto: CreateRoleDto) {
    try {
      const permissionIds = this.normalizePermissionIds(dto.permissionIds);
      const role = await this.prisma.role.findUnique({
        where: {
          name: dto.name.toLowerCase(),
        },
      });

      if (role) {
        throw new ConflictException('Role already exist!');
      }

      await this.ensurePermissionsExist(permissionIds);

      const newRole = await this.prisma.role.create({
        data: {
          name: dto.name.toLowerCase(),

          permissions: {
            connect: permissionIds.map((id) => ({
              id,
            })),
          },
        },
        include: {
          permissions: true,
        },
      });

      return {
        message: 'Role Created Successfully',
        data: newRole,
      };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2003') {
          throw new NotFoundException('One or more permissions not found');
        } else {
          throw new InternalServerErrorException('Failed to create role');
        }
      }
      throw e;
    }
  }

  async updateRole(dto: UpdateRoleDto) {
    try {
      const permissionIds = this.normalizePermissionIds(dto.permissionIds);
      const role = await this.prisma.role.findUnique({
        where: { id: dto.roleId },
        include: {
          permissions: true,
        },
      });

      if (!role) {
        throw new NotFoundException('Role not found');
      }

      await this.ensurePermissionsExist(permissionIds);

      const newRole = await this.prisma.role.update({
        where: { id: role.id },
        data: {
          permissions: {
            set: permissionIds.map((id) => ({
              id,
            })),
          },
        },
        include: {
          permissions: true,
        },
      });
      return {
        message: 'Role updated successfully',
        data: newRole,
      };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2003' || e.code === 'P2025') {
          throw new NotFoundException('One or more permissions not found');
        } else {
          throw new InternalServerErrorException('Failed to update role');
        }
      }
      throw e;
    }
  }

  async deleteRole(roleId: string, user: { roleId: string }) {
    try {
      const role = await this.prisma.role.findUnique({
        where: { id: roleId },
      });

      if (!role) {
        throw new NotFoundException('Role not found');
      }
      if (user.roleId === role.id) {
        throw new ConflictException('You cannot delete your own role');
      }

      await this.prisma.role.delete({
        where: { id: roleId },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') {
          throw new NotFoundException('Role not found');
        } else if (error.code === 'P2003') {
          throw new ConflictException(
            'Cannot delete role because it is assigned to users',
          );
        }
      }
      throw error;
    }
  }

  async allRoles() {
    try {
      const roles = await this.prisma.role.findMany({
        include: {
          permissions: true,
        },
      });

      return {
        message: 'All roles retrieved successfully',
        data: roles,
      };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        throw new InternalServerErrorException('Failed to retrieve roles');
      }
      throw e;
    }
  }

  private normalizePermissionIds(permissionIds: string[]) {
    return [...new Set(permissionIds.map((id) => id.trim()).filter(Boolean))];
  }

  private async ensurePermissionsExist(permissionIds: string[]) {
    if (permissionIds.length === 0) {
      throw new NotFoundException('At least one permission is required');
    }

    const permissions = await this.prisma.permission.findMany({
      where: {
        id: {
          in: permissionIds,
        },
      },
      select: {
        id: true,
      },
    });

    const existingIds = new Set(permissions.map((permission) => permission.id));
    const missingIds = permissionIds.filter((id) => !existingIds.has(id));

    if (missingIds.length > 0) {
      throw new NotFoundException(
        `Permissions not found: ${missingIds.join(', ')}`,
      );
    }
  }

  async getRolePermissions(roleId: string): Promise<Set<string>> {
    const permissions = await this.prisma.permission.findMany({
      where: {
        roles: {
          some: {
            id: roleId,
          },
        },
      },
      select: {
        name: true,
      },
    });

    return new Set(permissions.map((p) => p.name));
  }

  async hasPermissions(
    roleId: string,
    requiredPermissions: string[],
  ): Promise<boolean> {
    const permissions = await this.getRolePermissions(roleId);

    return requiredPermissions.every((permission) =>
      permissions.has(permission),
    );
  }
}
