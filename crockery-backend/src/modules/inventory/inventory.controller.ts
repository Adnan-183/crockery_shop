import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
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
import { InventoryService } from './inventory.service';
import {
  AdjustInventoryDto,
  GetInventoryQueryDto,
  GetMovementsQueryDto,
} from './dto';

@ApiTags('store-inventory')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Query() query: GetInventoryQueryDto) {
    return this.inventoryService.findAll(store.id, query);
  }

  @Get(':variantId')
  @HttpCode(200)
  findOne(@GetStore() store: Store, @Param('variantId') variantId: string) {
    return this.inventoryService.findOne(store.id, variantId);
  }

  @Get(':variantId/movements')
  @HttpCode(200)
  listMovements(
    @GetStore() store: Store,
    @Param('variantId') variantId: string,
    @Query() query: GetMovementsQueryDto,
  ) {
    return this.inventoryService.listMovements(store.id, variantId, query);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post(':variantId/adjust')
  @HttpCode(200)
  adjust(
    @GetStore() store: Store,
    @Param('variantId') variantId: string,
    @Body() dto: AdjustInventoryDto,
    @GetUser('id') userId: string,
  ) {
    return this.inventoryService.adjust(store.id, variantId, dto, userId);
  }
}
