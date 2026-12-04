import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './modules/auth/auth.module';
import { APP_GUARD } from '@nestjs/core';
import { IpBlockerGuard } from './core/guards';
import { ThrottlerModule } from '@nestjs/throttler';
import { RoleModule } from './modules/role/role.module';
import { PermissionModule } from './modules/permission/permission.module';
import { CategoryModule } from './modules/category/category.module';
import { ProductModule } from './modules/product/product.module';
import { CartModule } from './modules/cart/cart.module';
import { OrderModule } from './modules/order/order.module';
import { TaskModule } from './modules/task/task.module';
import { ScheduleModule } from '@nestjs/schedule';
import { MailModule } from './modules/mail/mail.module';
import { StoreModule } from './modules/store/store.module';
import { AttributeModule } from './modules/attribute/attribute.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ProductMediaModule } from './modules/product-media/product-media.module';
import { CustomerModule } from './modules/customer/customer.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    AuthModule,
    ThrottlerModule.forRoot({
      throttlers: [
        {
          // ttl is MILLISECONDS in @nestjs/throttler v5+. This is a 60-second
          // window; the generous global limit lets a normal page (several API
          // calls) and multiple tabs through, while sensitive auth routes set
          // their own tight @Throttle (see AuthController).
          ttl: 60_000,
          limit: 100,
          // An IP that breaks a limit is blocked for this long (IpBlockerGuard).
          blockDuration: 60_000,
        },
      ],
    }),
    ScheduleModule.forRoot(),
    RoleModule,
    PermissionModule,
    CategoryModule,
    ProductModule,
    CartModule,
    OrderModule,
    TaskModule,
    MailModule,
    StoreModule,
    AttributeModule,
    InventoryModule,
    ProductMediaModule,
    CustomerModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: IpBlockerGuard,
    },
  ],
})
export class AppModule {}
