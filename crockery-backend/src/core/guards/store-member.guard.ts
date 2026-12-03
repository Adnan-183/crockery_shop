import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../../database/prisma.service';

interface RequestUser {
  id: string;
  email: string;
  roleId: string;
  role: string;
}

@Injectable()
export class StoreMemberGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: RequestUser }>();

    const user = request.user;
    if (!user) {
      throw new UnauthorizedException('User is not authenticated');
    }

    const store = request.store;
    if (!store) {
      throw new UnauthorizedException(
        'Store context is not resolved. StoreContextGuard must run first',
      );
    }

    const membership = await this.prisma.storeUser.findUnique({
      where: {
        storeId_userId: {
          storeId: store.id,
          userId: user.id,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('You are not a member of this store');
    }

    request.storeMembership = membership;

    return true;
  }
}
