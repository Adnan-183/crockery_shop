import { SetMetadata } from '@nestjs/common';
import { StoreRole } from '@prisma/client';

export const STORE_ROLES_KEY = 'storeRoles';

export const StoreRoles = (...roles: StoreRole[]) =>
  SetMetadata(STORE_ROLES_KEY, roles);
