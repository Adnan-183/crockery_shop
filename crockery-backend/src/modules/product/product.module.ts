import { Module } from '@nestjs/common';
import { ProductService } from './product.service';
import { ProductController } from './product.controller';
import { ProductStorefrontController } from './product-storefront.controller';
import { StoreModule } from '../store/store.module';
import { InventoryModule } from '../inventory/inventory.module';

@Module({
  imports: [StoreModule, InventoryModule],
  controllers: [ProductController, ProductStorefrontController],
  providers: [ProductService],
  exports: [ProductService],
})
export class ProductModule {}
