import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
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
  GetStoreOrdersQueryDto,
  ReviewAdvancePaymentDto,
  UpdateOrderStatusDto,
} from './dto';
import { StoreOrderService } from './store-order.service';

@ApiTags('store-orders')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/orders')
export class StoreOrderController {
  constructor(private readonly storeOrderService: StoreOrderService) {}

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
