import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { parseAdvanceAccounts } from './advance-payment';
import { UpdateStoreSettingsDto } from './dto';
import { STORE_SETTINGS_SELECT } from './store-settings.constants';

/**
 * Store-scoped Settings (currency, timezone only — see
 * `store-settings.constants.ts` for why the rest of `StoreSettings` isn't
 * exposed here). `storeId` always comes from the caller having already
 * resolved a `Store` through `StoreContextGuard`/`StoreMemberGuard`; this
 * service never re-derives tenant scope from anything else, and never
 * touches Product, ProductVariant, Order, Payment or Inventory rows.
 */
@Injectable()
export class StoreSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async findOne(storeId: string) {
    const settings = await this.findOrThrow(storeId);
    return { message: 'Store settings retrieved successfully', data: settings };
  }

  /**
   * Partial update: a field left out of `dto` is passed through as
   * `undefined`, which Prisma leaves untouched. An entirely empty body is a
   * valid no-op that still round-trips through Prisma and returns the
   * current settings unchanged (the same convention `CustomerService.update`
   * already uses for its own optional fields) — not a 400.
   */
  async update(storeId: string, dto: UpdateStoreSettingsDto) {
    const current = await this.findOrThrow(storeId);

    // An advance (deposit) needs somewhere to send it: refuse a percent with no usable account.
    const percent = dto.advancePaymentPercent !== undefined ? dto.advancePaymentPercent : current.advancePaymentPercent;
    const accounts =
      dto.advancePaymentAccounts !== undefined
        ? (dto.advancePaymentAccounts ?? [])
        : parseAdvanceAccounts(current.advancePaymentAccounts);
    if (percent != null && accounts.length === 0) {
      throw new BadRequestException('Add at least one payment account before asking for an advance payment');
    }

    const settings = await this.prisma.storeSettings.update({
      where: { storeId },
      data: {
        currency: dto.currency,
        timezone: dto.timezone,
        preorderShipsFrom: dto.preorderShipsFrom,
        advancePaymentPercent: dto.advancePaymentPercent,
        advancePaymentAccounts:
          dto.advancePaymentAccounts === null
            ? Prisma.DbNull
            : (dto.advancePaymentAccounts as unknown as Prisma.InputJsonValue | undefined),
      },
      select: STORE_SETTINGS_SELECT,
    });

    return { message: 'Store settings updated successfully', data: settings };
  }

  /**
   * Every Store is given its StoreSettings row in the same transaction that
   * creates the Store (`StoreService.create`), and the live database has
   * exactly one settings row per store today (verified before writing this
   * service — see the phase report). This 404 is defensive, not a path that
   * is expected to be reachable; it deliberately does NOT auto-create a
   * missing row, since silently repairing data was not something to decide
   * inside a GET/PATCH request.
   */
  private async findOrThrow(storeId: string) {
    const settings = await this.prisma.storeSettings.findUnique({
      where: { storeId },
      select: STORE_SETTINGS_SELECT,
    });

    if (!settings) {
      throw new NotFoundException('Store settings not found');
    }

    return settings;
  }
}
