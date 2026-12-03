import {
  Body,
  Controller,
  Delete,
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
import { ProductService } from './product.service';
import {
  CreateProductDto,
  CreateProductVariantDto,
  GetProductsDto,
  UpdateProductDto,
  UpdateProductVariantDto,
} from './dto';

@ApiTags('store-products')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/products')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  create(@GetStore() store: Store, @Body() dto: CreateProductDto) {
    return this.productService.create(store.id, dto);
  }

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Query() query: GetProductsDto) {
    return this.productService.findAll(store.id, query);
  }

  @Get(':productId')
  @HttpCode(200)
  findOne(@GetStore() store: Store, @Param('productId') productId: string) {
    return this.productService.findOne(store.id, productId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':productId')
  @HttpCode(200)
  update(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productService.update(store.id, productId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':productId')
  @HttpCode(200)
  remove(@GetStore() store: Store, @Param('productId') productId: string) {
    return this.productService.remove(store.id, productId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post(':productId/variants')
  @HttpCode(201)
  addVariant(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Body() dto: CreateProductVariantDto,
  ) {
    return this.productService.addVariant(store.id, productId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':productId/variants/:variantId')
  @HttpCode(200)
  updateVariant(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
    @Body() dto: UpdateProductVariantDto,
  ) {
    return this.productService.updateVariant(store.id, productId, variantId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':productId/variants/:variantId')
  @HttpCode(200)
  removeVariant(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
  ) {
    return this.productService.removeVariant(store.id, productId, variantId);
  }
}
