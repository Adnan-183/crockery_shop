import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { StoreRole } from '@prisma/client';
import type { Store } from '@prisma/client';
import { GetStore, GetUser, StoreRoles } from '../../config/decorators';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import {
  CancelOrderDto,
  CreateManualOrderDto,
  GetStoreOrdersQueryDto,
  ReviewAdvancePaymentDto,
  UpdateOrderStatusDto,
} from './dto';
import { CheckoutService } from './checkout.service';
import { StoreOrderService } from './store-order.service';

@ApiTags('store-orders')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/orders')
export class StoreOrderController {
  constructor(
    private readonly storeOrderService: StoreOrderService,
    private readonly checkoutService: CheckoutService,
  ) {}

  /**
   * Staff enter an order the customer placed outside the website (WhatsApp,
   * phone, in-store). Priced and stock-checked exactly like checkout. A retry
   * with the same orderKey returns the original order (200) instead of a
   * second one (201).
   */
  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  async create(
    @GetStore() store: Store,
    @Body() dto: CreateManualOrderDto,
    @GetUser('id') userId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { id, created } = await this.checkoutService.createManualOrder(store.id, dto, userId);
    res.status(created ? 201 : 200);
    const { data } = await this.storeOrderService.findOne(store.id, id);
    return {
      message: created ? 'Order created successfully' : 'Order already created',
      data,
    };
  }

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Query() query: GetStoreOrdersQueryDto) {
    return this.storeOrderService.findAll(store.id, query);
  }

  @Get(':orderId')
  @HttpCode(200)
  findOne(@GetStore() store: Store, @Param('orderId') orderId: string) {
    return this.storeOrderService.findOne(store.id, orderId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':orderId/status')
  @HttpCode(200)
  updateStatus(
    @GetStore() store: Store,
    @Param('orderId') orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.storeOrderService.updateStatus(store.id, orderId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':orderId/advance-payment')
  @HttpCode(200)
  reviewAdvancePayment(
    @GetStore() store: Store,
    @Param('orderId') orderId: string,
    @Body() dto: ReviewAdvancePaymentDto,
  ) {
    return this.storeOrderService.reviewAdvancePayment(store.id, orderId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post(':orderId/cancel')
  @HttpCode(200)
  cancel(
    @GetStore() store: Store,
    @Param('orderId') orderId: string,
    @Body() dto: CancelOrderDto,
    @GetUser('id') userId: string,
  ) {
    return this.storeOrderService.cancel(store.id, orderId, dto, userId);
  }
}
