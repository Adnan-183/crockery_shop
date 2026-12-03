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
import { GetStore, StoreRoles } from '../../config/decorators';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { CustomerService } from './customer.service';
import { CreateCustomerDto, GetCustomersQueryDto, UpdateCustomerDto } from './dto';

@ApiTags('store-customers')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/customers')
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Query() query: GetCustomersQueryDto) {
    return this.customerService.findAll(store.id, query);
  }

  @Get(':customerId')
  @HttpCode(200)
  findOne(@GetStore() store: Store, @Param('customerId') customerId: string) {
    return this.customerService.findOne(store.id, customerId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  create(@GetStore() store: Store, @Body() dto: CreateCustomerDto) {
    return this.customerService.create(store.id, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':customerId')
  @HttpCode(200)
  update(
    @GetStore() store: Store,
    @Param('customerId') customerId: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customerService.update(store.id, customerId, dto);
  }
}
