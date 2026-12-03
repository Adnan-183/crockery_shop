import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { StoreRole } from '@prisma/client';
import type { Store } from '@prisma/client';
import { GetStore, StoreRoles } from '../../config/decorators';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import {
  CreateProductImageUploadDto,
  DiscardProductImageUploadDto,
} from './dto';
import { ProductMediaService } from './product-media.service';

/**
 * Product image uploads (Vercel Blob client uploads). The store comes from the
 * URL and is checked by the guards; the caller must be its OWNER or ADMIN
 * (StoreRoleGuard reads roles per handler, so each route declares them).
 */
@ApiTags('store-product-media')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/product-media/uploads')
export class ProductImageUploadController {
  constructor(private readonly mediaService: ProductMediaService) {}

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      "Authorize one image upload: returns a short-lived client token for a pathname in this store's folder. The browser uploads the file to Vercel Blob with it, then adds the resulting URL as product media.",
  })
  create(@GetStore() store: Store, @Body() dto: CreateProductImageUploadDto) {
    return this.mediaService.createUpload(store.id, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post('discard')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Delete an uploaded image of this store that no product uses (e.g. removed from the form before saving).',
  })
  discard(@GetStore() store: Store, @Body() dto: DiscardProductImageUploadDto) {
    return this.mediaService.discardUpload(store.id, dto);
  }
}
