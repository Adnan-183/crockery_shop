import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
} from '@nestjs/throttler';
import type {
  ThrottlerLimitDetail,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';

@Injectable()
export class IpBlockerGuard extends ThrottlerGuard {
  private readonly blockedIps = new Set<string>();

  constructor(
    @InjectThrottlerOptions()
    protected readonly options: ThrottlerModuleOptions,
    @InjectThrottlerStorage()
    protected readonly storageService: ThrottlerStorage,
    protected readonly reflector: Reflector,
  ) {
    super(options, storageService, reflector);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request: Request = context.switchToHttp().getRequest();
    const ip = this.getIp(request);

    if (this.blockedIps.has(ip)) {
      throw new ForbiddenException(
        'Your IP has been blocked due to too many requests.',
      );
    }

    return super.canActivate(context);
  }

  protected throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const request: Request = context.switchToHttp().getRequest();
    const ip = this.getIp(request);
    const blockDuration =
      throttlerLimitDetail.timeToBlockExpire > 0
        ? throttlerLimitDetail.timeToBlockExpire * 1000
        : 300000;

    this.blockedIps.add(ip);
    setTimeout(() => this.blockedIps.delete(ip), blockDuration);

    return Promise.reject(
      new ForbiddenException('Too many requests, try again later.'),
    );
  }

  private getIp(request: Request): string {
    return request.ip ?? request.socket.remoteAddress ?? 'unknown';
  }
}
