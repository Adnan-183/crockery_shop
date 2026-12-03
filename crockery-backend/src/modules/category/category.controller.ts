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
import { CategoryService } from './category.service';
import { CreateCategoryDto, GetCategoriesQueryDto, UpdateCategoryDto } from './dto';

@ApiTags('store-categories')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/categories')
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  create(@GetStore() store: Store, @Body() dto: CreateCategoryDto) {
    return this.categoryService.create(store.id, dto);
  }

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Query() query: GetCategoriesQueryDto) {
    return this.categoryService.findAll(store.id, query);
  }

  @Get(':categoryId')
  @HttpCode(200)
  findOne(@GetStore() store: Store, @Param('categoryId') categoryId: string) {
    return this.categoryService.findOne(store.id, categoryId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':categoryId')
  @HttpCode(200)
  update(
    @GetStore() store: Store,
    @Param('categoryId') categoryId: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoryService.update(store.id, categoryId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':categoryId')
  @HttpCode(200)
  remove(@GetStore() store: Store, @Param('categoryId') categoryId: string) {
    return this.categoryService.remove(store.id, categoryId);
  }
}
