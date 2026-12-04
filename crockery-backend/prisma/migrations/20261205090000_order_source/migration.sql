-- Where an order came from: storefront checkout, or entered by staff for a
-- WhatsApp / phone / in-store sale. Existing orders are website orders.
CREATE TYPE "OrderSource" AS ENUM ('WEBSITE', 'WHATSAPP', 'PHONE', 'IN_STORE');

ALTER TABLE "order"
  ADD COLUMN "source" "OrderSource" NOT NULL DEFAULT 'WEBSITE',
  ADD COLUMN "note" TEXT,
  ADD COLUMN "createdById" TEXT;

CREATE INDEX "order_storeId_source_idx" ON "order"("storeId", "source");
