import { Controller, Get, HttpCode, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ProductService } from './product.service';
import { GetPublicProductsDto } from './dto';

@ApiTags('storefront-products')
@Controller('storefront/:storeSlug/products')
export class ProductStorefrontController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @HttpCode(200)
  findAll(
    @Param('storeSlug') storeSlug: string,
    @Query() query: GetPublicProductsDto,
  ) {
    return this.productService.findAllPublic(storeSlug, {
      page: query.page,
      limit: query.limit,
      search: query.search,
      categorySlug: query.categorySlug,
    });
  }

  @Get(':slug')
  @HttpCode(200)
  findOne(@Param('storeSlug') storeSlug: string, @Param('slug') slug: string) {
    return this.productService.findOnePublicBySlug(storeSlug, slug);
  }
}
