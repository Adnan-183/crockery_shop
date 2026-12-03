import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const GetStore = createParamDecorator(
  (data: string | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const store = request.store;
    return data ? store?.[data] : store;
  },
);
