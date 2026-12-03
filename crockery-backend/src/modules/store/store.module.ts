import { Module } from '@nestjs/common';
import { StoreService } from './store.service';
import { StoreController } from './store.controller';
import { StoreMemberService } from './store-member.service';
import { StoreMemberController } from './store-member.controller';
import { StoreSettingsService } from './store-settings.service';
import { StoreSettingsController } from './store-settings.controller';
import { StoreStorefrontController } from './store-storefront.controller';
import { StoreOwnerService } from './store-owner.service';
import { StoreOwnerController } from './store-owner.controller';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [MailModule],
  controllers: [
    StoreController,
    StoreMemberController,
    StoreSettingsController,
    StoreStorefrontController,
    StoreOwnerController,
  ],
  providers: [
    StoreService,
    StoreMemberService,
    StoreSettingsService,
    StoreOwnerService,
  ],
  exports: [
    StoreService,
    StoreMemberService,
    StoreSettingsService,
    StoreOwnerService,
  ],
})
export class StoreModule {}
