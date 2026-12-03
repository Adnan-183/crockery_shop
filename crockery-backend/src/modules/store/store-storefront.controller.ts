import { Controller, Get, HttpCode, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { StoreService } from './store.service';
import { activePreorderDate } from './preorder';
import { activeAdvancePayment } from './advance-payment';

/**
 * Public store identity for the storefront. Unknown and inactive stores both
 * 404. Internal fields (id, ownerId, isActive, members, timestamps) are never
 * exposed.
 */
@ApiTags('storefront-store')
@Controller('storefront/:storeSlug')
export class StoreStorefrontController {
  constructor(private readonly storeService: StoreService) {}

  @Get()
  @HttpCode(200)
  async findOne(@Param('storeSlug') storeSlug: string) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const settings = store.settings;

    return {
      message: 'Store retrieved successfully',
      data: {
        slug: store.slug,
        name: store.name,
        description: store.description,
        logoUrl: settings?.logoUrl ?? null,
        currency: settings?.currency ?? 'PKR',
        timezone: settings?.timezone ?? 'Asia/Karachi',
        contactEmail: settings?.contactEmail ?? null,
        contactPhone: settings?.contactPhone ?? null,
        whatsapp: settings?.whatsapp ?? null,
        address: settings?.address ?? null,
        facebookUrl: settings?.facebookUrl ?? null,
        instagramUrl: settings?.instagramUrl ?? null,
        tiktokUrl: settings?.tiktokUrl ?? null,
        metaTitle: settings?.metaTitle ?? null,
        metaDescription: settings?.metaDescription ?? null,
        // ISO date while the store is taking pre-bookings, otherwise null.
        preorderShipsFrom: activePreorderDate(settings)?.toISOString() ?? null,
        // { percent, accounts } when checkout asks for a manual advance transfer, otherwise null.
        advancePayment: activeAdvancePayment(settings),
      },
    };
  }
}
