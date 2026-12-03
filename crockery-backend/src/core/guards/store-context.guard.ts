import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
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
export class StoreContextGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: RequestUser }>();

    const storeId = request.params?.storeId;

    if (!storeId || typeof storeId !== 'string' || !storeId.trim()) {
      throw new BadRequestException('A valid storeId route parameter is required');
    }

    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID '${storeId}' not found`);
    }

    const isPlatformAdmin = request.user?.role === 'SuperAdmin';

    if (!store.isActive && !isPlatformAdmin) {
      throw new ForbiddenException('This store is not active');
    }

    request.store = store;

    return true;
  }
}
