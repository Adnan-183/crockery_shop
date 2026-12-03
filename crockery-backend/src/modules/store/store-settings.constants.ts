import { Prisma } from '@prisma/client';

/**
 * The deliberately small merchant-facing StoreSettings contract: just enough
 * to identify which store this is and read/write its currency and timezone.
 *
 * `StoreSettings` also has `logoUrl`, `faviconUrl`, `primaryColor`,
 * `secondaryColor`, `contactEmail`, `contactPhone`, `whatsapp`, `address`,
 * `facebookUrl`, `instagramUrl`, `tiktokUrl`, `metaTitle`, `metaDescription`
 * (branding/contact/SEO — out of scope for this task) and `id`, `createdAt`,
 * `updatedAt` (internal). None of those are selected here; see the phase
 * report for the full classification.
 */
export const STORE_SETTINGS_SELECT = {
  storeId: true,
  currency: true,
  timezone: true,
  preorderShipsFrom: true,
  advancePaymentPercent: true,
  advancePaymentAccounts: true,
} satisfies Prisma.StoreSettingsSelect;
