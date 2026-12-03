import { Prisma } from '@prisma/client';

export const MEDIA_ORDER_BY: Prisma.ProductMediaOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
];

// Primary image first, then the regular gallery order — used for list "cover image" lookups.
export const PRIMARY_FIRST_ORDER_BY: Prisma.ProductMediaOrderByWithRelationInput[] = [
  { isPrimary: 'desc' },
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
];

export const ADMIN_MEDIA_SELECT = {
  id: true,
  url: true,
  altText: true,
  sortOrder: true,
  isPrimary: true,
} satisfies Prisma.ProductMediaSelect;

export const PUBLIC_MEDIA_SELECT = {
  url: true,
  altText: true,
  isPrimary: true,
} satisfies Prisma.ProductMediaSelect;

// Full gallery (detail views).
export const ADMIN_MEDIA_GALLERY_INCLUDE = {
  select: ADMIN_MEDIA_SELECT,
  orderBy: MEDIA_ORDER_BY,
} satisfies Prisma.Product$mediaArgs;

export const PUBLIC_MEDIA_GALLERY_SELECT = {
  select: PUBLIC_MEDIA_SELECT,
  orderBy: MEDIA_ORDER_BY,
} satisfies Prisma.Product$mediaArgs;

// Single cover image (list views): the primary one, or the first by order if none is primary.
export const ADMIN_MEDIA_COVER_INCLUDE = {
  select: ADMIN_MEDIA_SELECT,
  orderBy: PRIMARY_FIRST_ORDER_BY,
  take: 1,
} satisfies Prisma.Product$mediaArgs;

export const PUBLIC_MEDIA_COVER_SELECT = {
  select: PUBLIC_MEDIA_SELECT,
  orderBy: PRIMARY_FIRST_ORDER_BY,
  take: 1,
} satisfies Prisma.Product$mediaArgs;
