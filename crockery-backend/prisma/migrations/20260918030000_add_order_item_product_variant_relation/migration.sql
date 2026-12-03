-- Give OrderItem an identity link back to the ProductVariant it was ordered
-- from, alongside its existing snapshot fields (productName, sku, price,
-- discount, quantity). The snapshot stays authoritative for historical
-- display; productVariantId is only used to safely locate the live variant
-- row (e.g. for stock restoration) now that ProductVariant.sku is scoped
-- per store instead of globally unique.
--
-- ON DELETE SET NULL: deleting a ProductVariant must never delete order
-- history — the OrderItem row (and its snapshot) survives, only the link
-- is cleared.

-- Step 1: Add the nullable relation column, its index, and FK.
ALTER TABLE "order_item" ADD COLUMN "productVariantId" TEXT;
CREATE INDEX "order_item_productVariantId_idx" ON "order_item"("productVariantId");
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_productVariantId_fkey" FOREIGN KEY ("productVariantId") REFERENCES "product_variant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Step 2: Backfill ONLY where a given sku resolves to exactly one
-- ProductVariant across the whole table. Do not guess when a sku is
-- unmatched or ambiguous (matches more than one variant) — those rows are
-- left with productVariantId = NULL, which the application already treats
-- as "no safely resolvable variant" (see OrderService stock restoration).
UPDATE "order_item" oi
SET "productVariantId" = matched.id
FROM (
  SELECT sku, MIN(id) AS id, COUNT(*) AS match_count
  FROM "product_variant"
  GROUP BY sku
) matched
WHERE oi.sku = matched.sku
  AND matched.match_count = 1
  AND oi."productVariantId" IS NULL;

-- Step 3: Report anything left unresolved so it's visible in migration
-- output instead of silently disappearing.
DO $$
DECLARE
  unresolved_count INTEGER;
BEGIN
  SELECT count(*) INTO unresolved_count
  FROM "order_item"
  WHERE "productVariantId" IS NULL;

  IF unresolved_count > 0 THEN
    RAISE NOTICE 'add_order_item_product_variant_relation: % order_item row(s) left with productVariantId = NULL (sku had zero or multiple matching ProductVariant rows). Snapshot fields are preserved; these rows are simply not linked to a live variant.', unresolved_count;
  END IF;
END $$;
