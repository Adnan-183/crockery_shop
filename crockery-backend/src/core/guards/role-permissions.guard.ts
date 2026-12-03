import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
import { RoleService } from '../../modules/role/role.service';


interface RequestUser {
  role?: string;
  roleId?: string;
}

@Injectable()
export class RolePermissionGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private rolePermissionService: RoleService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.get<string[]>(
      'permissions',
      context.getHandler(),
    );

    if (!requiredPermissions) return true;
    console.log("required PErmissions", requiredPermissions);

    const request = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    const user = request.user;
    if (!user?.roleId) throw new ForbiddenException('No user found');

    if (user.role === 'SuperAdmin') return true;
    
const hasPermission = await this.rolePermissionService.hasPermissions(user.roleId, requiredPermissions);
    if (!hasPermission) {
      throw new ForbiddenException('You do not have permission');
    }

    return true;
  }
}
