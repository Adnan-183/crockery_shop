import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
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
import { StoreSettingsService } from './store-settings.service';
import { UpdateStoreSettingsDto } from './dto';

/**
 * Merchant-facing Store Settings (currency, timezone). Deliberately separate
 * from `StoreController`, which stays platform-admin-only for Store identity
 * (name/slug/description) and lifecycle (activate/deactivate/create) — this
 * controller uses the ordinary tenant model instead: any store member can
 * read; only OWNER/ADMIN can write. `storeId` comes from the route only.
 */
@ApiTags('store-settings')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/settings')
export class StoreSettingsController {
  constructor(private readonly settingsService: StoreSettingsService) {}

  @Get()
  @HttpCode(200)
  findOne(@GetStore() store: Store) {
    return this.settingsService.findOne(store.id);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch()
  @HttpCode(200)
  update(@GetStore() store: Store, @Body() dto: UpdateStoreSettingsDto) {
    return this.settingsService.update(store.id, dto);
  }
}
