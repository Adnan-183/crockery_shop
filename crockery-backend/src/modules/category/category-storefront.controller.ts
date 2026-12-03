import { Controller, Get, HttpCode, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CategoryService } from './category.service';
import { GetCategoriesQueryDto } from './dto';

@ApiTags('storefront-categories')
@Controller('storefront/:storeSlug/categories')
export class CategoryStorefrontController {
  constructor(private readonly categoryService: CategoryService) {}

  @Get()
  @HttpCode(200)
  findAll(
    @Param('storeSlug') storeSlug: string,
    @Query() query: GetCategoriesQueryDto,
  ) {
    return this.categoryService.findAllPublic(storeSlug, {
      page: query.page,
      limit: query.limit,
      search: query.search,
      parentId: query.parentId,
    });
  }

  @Get(':slug')
  @HttpCode(200)
  findOne(@Param('storeSlug') storeSlug: string, @Param('slug') slug: string) {
    return this.categoryService.findOnePublicBySlug(storeSlug, slug);
  }
}
