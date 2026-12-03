import { Module } from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { MailService } from '../mail/mail.services';
import { InventoryModule } from '../inventory/inventory.module';
import { StoreModule } from '../store/store.module';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { StoreOrderController } from './store-order.controller';
import { StoreOrderService } from './store-order.service';

@Module({
  imports: [InventoryModule, StoreModule],
  controllers: [OrderController, CheckoutController, StoreOrderController],
  providers: [OrderService, CheckoutService, StoreOrderService, MailService],
})
export class OrderModule {}
