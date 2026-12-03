import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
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
import { CustomerAddressService } from './customer-address.service';
import { CreateCustomerAddressDto, UpdateCustomerAddressDto } from './dto';

@ApiTags('store-customer-addresses')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/customers/:customerId/addresses')
export class CustomerAddressController {
  constructor(private readonly addressService: CustomerAddressService) {}

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Param('customerId') customerId: string) {
    return this.addressService.findAll(store.id, customerId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  create(
    @GetStore() store: Store,
    @Param('customerId') customerId: string,
    @Body() dto: CreateCustomerAddressDto,
  ) {
    return this.addressService.create(store.id, customerId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':addressId')
  @HttpCode(200)
  update(
    @GetStore() store: Store,
    @Param('customerId') customerId: string,
    @Param('addressId') addressId: string,
    @Body() dto: UpdateCustomerAddressDto,
  ) {
    return this.addressService.update(store.id, customerId, addressId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':addressId')
  @HttpCode(200)
  remove(
    @GetStore() store: Store,
    @Param('customerId') customerId: string,
    @Param('addressId') addressId: string,
  ) {
    return this.addressService.remove(store.id, customerId, addressId);
  }
}
