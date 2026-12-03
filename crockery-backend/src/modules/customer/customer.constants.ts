import { Prisma } from '@prisma/client';

export const CUSTOMER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CustomerSelect;

export const ADDRESS_SELECT = {
  id: true,
  label: true,
  fullName: true,
  phone: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
  stateProvince: true,
  postalCode: true,
  country: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CustomerAddressSelect;

// Default first, then oldest first; id makes the order fully deterministic.
export const ADDRESS_ORDER_BY: Prisma.CustomerAddressOrderByWithRelationInput[] = [
  { isDefault: 'desc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

// Used to pick the replacement default when the default address is deleted.
export const ADDRESS_PROMOTION_ORDER_BY: Prisma.CustomerAddressOrderByWithRelationInput[] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];
