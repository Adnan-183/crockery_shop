import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CartService } from './cart.service';
import { JwtGuard } from '../../core/guards';
import { GetUser } from '../../config/decorators';
import {
  AddItemToCart,
  UpdateCartDto,
  UpdateStorefrontCartItemDto,
} from './dto';
import { DeleteCartDto } from './dto/delete-cart.dto';

@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @UseGuards(JwtGuard)
  @Post()
  addToCart(@GetUser() user: any, @Body() AddItemToCart: AddItemToCart) {
    return this.cartService.addToCart(user.id, AddItemToCart);
  }

  @UseGuards(JwtGuard)
  @Get()
  async findAll(@GetUser() user: any) {
    return await this.cartService.findAll(user.id);
  }

  @UseGuards(JwtGuard)
  @Patch()
  update(@GetUser() user: any, @Body() updateCartDto: UpdateCartDto) {
    return this.cartService.update(user.id, updateCartDto);
  }

  @UseGuards(JwtGuard)
  @Delete()
  remove(@GetUser() user: any, @Body() DeleteCartDto: DeleteCartDto) {
    return this.cartService.remove(
      user.id,
      DeleteCartDto.cartId,
      DeleteCartDto.productVariantId,
    );
  }
}

@Controller('storefront/:storeSlug/cart')
export class StorefrontCartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  async getCart(
    @Param('storeSlug') storeSlug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.cartService.getPublicCart(
      storeSlug,
      req.cookies ?? {},
    );
    this.applyCookieInstructions(res, result);
    return result.response;
  }

  @Post('items')
  async addItem(
    @Param('storeSlug') storeSlug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: AddItemToCart,
  ) {
    const result = await this.cartService.addPublicItem(
      storeSlug,
      req.cookies ?? {},
      dto,
    );
    this.applyCookieInstructions(res, result);
    return result.response;
  }

  @Patch('items/:itemId')
  async updateItem(
    @Param('storeSlug') storeSlug: string,
    @Param('itemId') itemId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: UpdateStorefrontCartItemDto,
  ) {
    const result = await this.cartService.updatePublicItem(
      storeSlug,
      req.cookies ?? {},
      itemId,
      dto,
    );
    this.applyCookieInstructions(res, result);
    return result.response;
  }

  @Delete('items/:itemId')
  async removeItem(
    @Param('storeSlug') storeSlug: string,
    @Param('itemId') itemId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.cartService.removePublicItem(
      storeSlug,
      req.cookies ?? {},
      itemId,
    );
    this.applyCookieInstructions(res, result);
    return result.response;
  }

  @Delete()
  async clearCart(
    @Param('storeSlug') storeSlug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.cartService.clearPublicCart(
      storeSlug,
      req.cookies ?? {},
    );
    this.applyCookieInstructions(res, result);
    return result.response;
  }

  private applyCookieInstructions(res: Response, result: any) {
    if (result.setCookie) {
      res.cookie(
        result.setCookie.name,
        result.setCookie.value,
        result.setCookie.options,
      );
    }
    if (result.clearCookie) {
      res.clearCookie(result.clearCookie.name, result.clearCookie.options);
    }
  }
}
