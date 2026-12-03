-- Phase 10: store-scoped guest checkout and immutable COD order snapshots.
-- All new Order fields are nullable so legacy rows remain valid.

CREATE TYPE "PaymentMethod" AS ENUM ('COD');
CREATE TYPE "OrderPaymentStatus" AS ENUM ('UNPAID', 'PAID');

ALTER TABLE "customer"
  ADD COLUMN "phoneNormalized" TEXT;

ALTER TABLE "order"
  ADD COLUMN "storeId" TEXT,
  ADD COLUMN "customerId" TEXT,
  ADD COLUMN "checkoutKey" TEXT,
  ADD COLUMN "checkoutPayloadHash" TEXT,
  ADD COLUMN "checkoutFingerprint" TEXT,
  ADD COLUMN "guestCartTokenHash" TEXT,
  ADD COLUMN "orderNumber" TEXT,
  ADD COLUMN "customerFirstName" TEXT,
  ADD COLUMN "customerLastName" TEXT,
  ADD COLUMN "customerEmail" TEXT,
  ADD COLUMN "customerPhone" TEXT,
  ADD COLUMN "shippingAddressLine1" TEXT,
  ADD COLUMN "shippingAddressLine2" TEXT,
  ADD COLUMN "shippingCity" TEXT,
  ADD COLUMN "shippingStateProvince" TEXT,
  ADD COLUMN "shippingPostalCode" TEXT,
  ADD COLUMN "shippingCountry" TEXT,
  ADD COLUMN "paymentMethod" "PaymentMethod",
  ADD COLUMN "paymentStatus" "OrderPaymentStatus",
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "subtotal" DECIMAL(18,2),
  ADD COLUMN "discountAmount" DECIMAL(18,2),
  ADD COLUMN "shippingAmount" DECIMAL(18,2);

-- Backfill only Orders where every item has a resolvable variant and all
-- variants belong to exactly one Store. Empty/mixed/unresolved Orders remain
-- unassigned rather than guessing ownership.
UPDATE "order" AS o
SET "storeId" = resolved."storeId"
FROM (
  SELECT oi."orderId", MIN(pv."storeId") AS "storeId"
  FROM "order_item" oi
  LEFT JOIN "product_variant" pv ON pv.id = oi."productVariantId"
  GROUP BY oi."orderId"
  HAVING COUNT(oi.id) > 0
    AND COUNT(*) FILTER (
      WHERE oi."productVariantId" IS NULL OR pv.id IS NULL OR pv."storeId" IS NULL
    ) = 0
    AND COUNT(DISTINCT pv."storeId") = 1
) AS resolved
WHERE o.id = resolved."orderId";

ALTER TABLE "order"
  ALTER COLUMN "userId" DROP NOT NULL;

ALTER TABLE "order"
  DROP CONSTRAINT "order_userId_fkey";

ALTER TABLE "order"
  ADD CONSTRAINT "order_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "user"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "order_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "store"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "order_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "customer"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "order_storeId_idx" ON "order"("storeId");
CREATE INDEX "order_customerId_idx" ON "order"("customerId");
CREATE UNIQUE INDEX "order_storeId_checkoutKey_key"
  ON "order"("storeId", "checkoutKey");
CREATE UNIQUE INDEX "order_storeId_orderNumber_key"
  ON "order"("storeId", "orderNumber");
CREATE UNIQUE INDEX "customer_storeId_phoneNormalized_key"
  ON "customer"("storeId", "phoneNormalized");

ALTER TABLE "order_item"
  ADD COLUMN "variantName" TEXT,
  ADD COLUMN "baseUnitPrice" DECIMAL(18,2),
  ADD COLUMN "discountPercent" DECIMAL(7,4),
  ADD COLUMN "discountAmount" DECIMAL(18,2),
  ADD COLUMN "effectiveUnitPrice" DECIMAL(18,2),
  ADD COLUMN "lineTotal" DECIMAL(18,2),
  ADD COLUMN "imageUrl" TEXT,
  ADD COLUMN "attributes" JSONB;
