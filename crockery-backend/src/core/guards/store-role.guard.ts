import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { StoreRole } from '@prisma/client';
import { STORE_ROLES_KEY } from '../../config/decorators/store-roles.decorator';

interface RequestUser {
  id: string;
  email: string;
  roleId: string;
  role: string;
}

@Injectable()
export class StoreRoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.get<StoreRole[]>(
      STORE_ROLES_KEY,
      context.getHandler(),
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: RequestUser }>();


    const membership = request.storeMembership;
    if (!membership) {
      throw new UnauthorizedException(
        'Store membership is not resolved. StoreMemberGuard must run first',
      );
    }

    if (!requiredRoles.includes(membership.storeRole)) {
      throw new ForbiddenException(
        `Requires one of the following store roles: ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
