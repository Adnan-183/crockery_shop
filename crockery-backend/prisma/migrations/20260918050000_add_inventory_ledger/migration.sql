-- Add the Inventory / InventoryMovement ledger and backfill one Inventory
-- row (+ one INITIAL movement) per existing ProductVariant.
--
-- ProductVariant.stock is NOT modified here — it remains the legacy,
-- temporarily-synchronized column. Inventory.quantity becomes the new
-- source of truth going forward, seeded from the current stock value.

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('INITIAL', 'ADJUSTMENT', 'SALE', 'RESTOCK', 'CANCELLATION', 'RETURN');

-- CreateTable
CREATE TABLE "inventory" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "productVariantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movement" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "type" "InventoryMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "previousQuantity" INTEGER NOT NULL,
    "newQuantity" INTEGER NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "inventory_productVariantId_key" ON "inventory"("productVariantId");

-- CreateIndex
CREATE INDEX "inventory_storeId_idx" ON "inventory"("storeId");

-- CreateIndex
CREATE INDEX "inventory_movement_storeId_idx" ON "inventory_movement"("storeId");

-- CreateIndex
CREATE INDEX "inventory_movement_inventoryId_idx" ON "inventory_movement"("inventoryId");

-- CreateIndex
CREATE INDEX "inventory_movement_referenceType_referenceId_idx" ON "inventory_movement"("referenceType", "referenceId");

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_productVariantId_fkey" FOREIGN KEY ("productVariantId") REFERENCES "product_variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movement" ADD CONSTRAINT "inventory_movement_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movement" ADD CONSTRAINT "inventory_movement_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "inventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movement" ADD CONSTRAINT "inventory_movement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: exactly one Inventory row per existing ProductVariant, seeded
-- from its current stock value. storeId is copied straight from the
-- variant (never guessed), keeping Inventory.storeId == ProductVariant.storeId.
INSERT INTO "inventory" (id, "storeId", "productVariantId", quantity, "reservedQuantity", "createdAt", "updatedAt")
SELECT gen_random_uuid(), pv."storeId", pv.id, pv.stock, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "product_variant" pv
WHERE NOT EXISTS (
  SELECT 1 FROM "inventory" i WHERE i."productVariantId" = pv.id
);

-- Backfill: one INITIAL movement per migrated Inventory row, documenting
-- where the starting quantity came from.
INSERT INTO "inventory_movement"
  (id, "storeId", "inventoryId", type, quantity, "previousQuantity", "newQuantity", "referenceType", "referenceId", reason, "createdById", "createdAt")
SELECT
  gen_random_uuid(), i."storeId", i.id, 'INITIAL', i.quantity, 0, i.quantity,
  'MIGRATION', NULL, 'Initial inventory migrated from ProductVariant.stock', NULL, CURRENT_TIMESTAMP
FROM "inventory" i
WHERE NOT EXISTS (
  SELECT 1 FROM "inventory_movement" im WHERE im."inventoryId" = i.id AND im.type = 'INITIAL'
);

-- Verify the invariant this migration establishes: one Inventory per
-- ProductVariant, with quantity matching the legacy stock column.
DO $$
DECLARE
  variant_count INTEGER;
  inventory_count INTEGER;
  mismatched_count INTEGER;
BEGIN
  SELECT count(*) INTO variant_count FROM "product_variant";
  SELECT count(*) INTO inventory_count FROM "inventory";

  IF variant_count <> inventory_count THEN
    RAISE EXCEPTION 'add_inventory_ledger: ProductVariant count (%) does not match Inventory count (%)', variant_count, inventory_count;
  END IF;

  SELECT count(*) INTO mismatched_count
  FROM "product_variant" pv
  JOIN "inventory" i ON i."productVariantId" = pv.id
  WHERE i.quantity <> pv.stock;

  IF mismatched_count > 0 THEN
    RAISE EXCEPTION 'add_inventory_ledger: % Inventory row(s) do not match their ProductVariant.stock', mismatched_count;
  END IF;
END $$;
