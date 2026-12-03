import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const GetStoreMembership = createParamDecorator(
  (data: string | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const storeMembership = request.storeMembership;
    return data ? storeMembership?.[data] : storeMembership;
  },
);
