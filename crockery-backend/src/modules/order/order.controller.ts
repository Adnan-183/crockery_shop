import { Controller, Get, Post, Body, Patch, Param, Delete, UseGuards } from '@nestjs/common';
import { OrderService } from './order.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { JwtGuard } from '../../core/guards';
import { GetUser } from '../../config/decorators';
import { ConfirmOrderDto } from './dto';

@Controller('order')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @UseGuards(JwtGuard)
  @Post()
  create(@Body() createOrderDto: CreateOrderDto, @GetUser('id') userId: string) {
    return this.orderService.create(createOrderDto, userId);
  }

  @UseGuards(JwtGuard)
  @Post('/confirm')
  async confirmOrder(@Body() dto : ConfirmOrderDto, @GetUser() user: any) {
    return await this.orderService.confirmOrder(dto.orderId, dto.paymentStatus, user);
  }

  @UseGuards(JwtGuard)
  @Get()
  getAllOrders(@GetUser() user: any) {
    return this.orderService.getAllOrders(user.id);
  }

}
