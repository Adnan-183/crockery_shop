-- Phase 9: Store-scoped guest carts.
-- Transitional nullable columns preserve legacy carts that cannot be safely
-- assigned to a store without inspecting live data.

ALTER TABLE "cart"
  ADD COLUMN "storeId" TEXT,
  ADD COLUMN "customerId" TEXT,
  ADD COLUMN "guestTokenHash" TEXT;

UPDATE "cart" AS c
SET "storeId" = resolved."storeId"
FROM (
  SELECT ci."cartId", MIN(pv."storeId") AS "storeId"
  FROM "cart_item" ci
  JOIN "product_variant" pv ON pv.id = ci."productVariantId"
  GROUP BY ci."cartId"
  HAVING COUNT(DISTINCT pv."storeId") = 1
) AS resolved
WHERE c.id = resolved."cartId";

CREATE UNIQUE INDEX "cart_guestTokenHash_key" ON "cart"("guestTokenHash");
CREATE INDEX "cart_storeId_idx" ON "cart"("storeId");
CREATE INDEX "cart_customerId_idx" ON "cart"("customerId");
CREATE INDEX "cart_storeId_guestTokenHash_idx" ON "cart"("storeId", "guestTokenHash");

ALTER TABLE "cart"
  ADD CONSTRAINT "cart_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "store"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart"
  ADD CONSTRAINT "cart_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "customer"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "cart"
  ALTER COLUMN "userId" DROP NOT NULL;

DROP INDEX IF EXISTS "cart_userId_key";

CREATE INDEX IF NOT EXISTS "cart_userId_idx" ON "cart"("userId");

CREATE UNIQUE INDEX "cart_item_cartId_productVariantId_key"
  ON "cart_item"("cartId", "productVariantId");
