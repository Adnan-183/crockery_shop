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
import { ProductMediaService } from './product-media.service';
import { CreateProductMediaDto, UpdateProductMediaDto } from './dto';

@ApiTags('store-product-media')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/products/:productId/media')
export class ProductMediaController {
  constructor(private readonly mediaService: ProductMediaService) {}

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Param('productId') productId: string) {
    return this.mediaService.findAll(store.id, productId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  create(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Body() dto: CreateProductMediaDto,
  ) {
    return this.mediaService.create(store.id, productId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':mediaId')
  @HttpCode(200)
  update(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Param('mediaId') mediaId: string,
    @Body() dto: UpdateProductMediaDto,
  ) {
    return this.mediaService.update(store.id, productId, mediaId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':mediaId')
  @HttpCode(200)
  remove(
    @GetStore() store: Store,
    @Param('productId') productId: string,
    @Param('mediaId') mediaId: string,
  ) {
    return this.mediaService.remove(store.id, productId, mediaId);
  }
}
