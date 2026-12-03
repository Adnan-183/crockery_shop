import { Store, StoreUser } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      store?: Store;
      storeMembership?: StoreUser;
    }
  }
}

export {};
