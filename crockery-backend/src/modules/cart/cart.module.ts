import { Module } from '@nestjs/common';
import { CartService } from './cart.service';
import { CartController, StorefrontCartController } from './cart.controller';
import { InventoryModule } from '../inventory/inventory.module';
import { StoreModule } from '../store/store.module';

@Module({
  imports: [InventoryModule, StoreModule],
  controllers: [CartController, StorefrontCartController],
  providers: [CartService],
})
export class CartModule {}
