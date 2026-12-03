import { Module } from '@nestjs/common';
import { CategoryService } from './category.service';
import { CategoryController } from './category.controller';
import { CategoryStorefrontController } from './category-storefront.controller';
import { StoreModule } from '../store/store.module';

@Module({
  imports: [StoreModule],
  controllers: [CategoryController, CategoryStorefrontController],
  providers: [CategoryService],
  exports: [CategoryService],
})
export class CategoryModule {}
