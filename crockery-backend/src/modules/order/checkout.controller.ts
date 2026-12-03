import { Body, Controller, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CheckoutService } from './checkout.service';
import { CheckoutDto } from './dto';

@Controller('storefront/:storeSlug/checkout')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post()
  async checkout(
    @Param('storeSlug') storeSlug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: CheckoutDto,
  ) {
    const result = await this.checkoutService.checkout(
      storeSlug,
      req.cookies ?? {},
      dto,
    );
    for (const cookie of result.clearCookies) {
      res.clearCookie(cookie.name, cookie.options);
    }
    return result.response;
  }
}
