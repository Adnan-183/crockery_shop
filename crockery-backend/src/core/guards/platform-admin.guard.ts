import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

interface RequestUser {
  id: string;
  email: string;
  roleId: string;
  role: string;
}

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('User is not authenticated');
    }

    if (user.role !== 'SuperAdmin') {
      throw new ForbiddenException(
        'Access denied. Platform Admin (SuperAdmin) access required',
      );
    }

    return true;
  }
}
