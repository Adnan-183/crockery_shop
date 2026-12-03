-- Phase 11: store-scoped order management.
-- Purely additive: existing enum values, rows and columns are untouched.

-- New fulfillment statuses. PAID stays for legacy online-payment Orders.
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED' AFTER 'PAID';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PROCESSING' AFTER 'CONFIRMED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PACKED' AFTER 'PROCESSING';

ALTER TABLE "order"
  ADD COLUMN "cancellationReason" TEXT,
  ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- Merchant order list: WHERE storeId = ? ORDER BY createdAt DESC.
CREATE INDEX "order_storeId_createdAt_idx" ON "order"("storeId", "createdAt");

-- At-most-once ledger effects (cancellation restock per OrderItem).
ALTER TABLE "inventory_movement"
  ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "inventory_movement_idempotencyKey_key"
  ON "inventory_movement"("idempotencyKey");
