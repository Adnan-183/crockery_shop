-- Make Product and ProductVariant tenant-scoped (store-owned resources).
--
-- Product.storeId is derived from its existing Category.storeId, and
-- ProductVariant.storeId is derived from its parent Product.storeId, since
-- every Category already belongs to a Store (see make_category_store_scoped).
--
--   1. Add storeId nullable on product and product_variant.
--   2. Backfill product.storeId from category.storeId.
--   3. Verify every product row now has a storeId.
--   4. Backfill product_variant.storeId from product.storeId.
--   5. Verify every product_variant row now has a storeId.
--   6. Enforce NOT NULL on both.
--   7. Drop the old global-uniqueness indexes (slug, sku).
--   8. Add foreign keys and store-scoped indexes/uniqueness.

-- Step 1: Add nullable columns.
ALTER TABLE "product" ADD COLUMN "storeId" TEXT;
ALTER TABLE "product_variant" ADD COLUMN "storeId" TEXT;

-- Step 2: Backfill product.storeId from its category's store.
UPDATE "product" p
SET "storeId" = c."storeId"
FROM "category" c
WHERE p."categoryId" = c.id
  AND p."storeId" IS NULL;

-- Step 3: Fail loudly instead of silently leaving orphaned products.
DO $$
DECLARE
  orphan_count INTEGER;
BEGIN
  SELECT count(*) INTO orphan_count FROM "product" WHERE "storeId" IS NULL;
  IF orphan_count > 0 THEN
    RAISE EXCEPTION 'Cannot make product store-scoped: % product row(s) have no resolvable category/store', orphan_count;
  END IF;
END $$;

-- Step 4: Backfill product_variant.storeId from its product's store.
UPDATE "product_variant" v
SET "storeId" = p."storeId"
FROM "product" p
WHERE v."productId" = p.id
  AND v."storeId" IS NULL;

-- Step 5: Fail loudly instead of silently leaving orphaned variants.
DO $$
DECLARE
  orphan_count INTEGER;
BEGIN
  SELECT count(*) INTO orphan_count FROM "product_variant" WHERE "storeId" IS NULL;
  IF orphan_count > 0 THEN
    RAISE EXCEPTION 'Cannot make product_variant store-scoped: % variant row(s) have no resolvable product/store', orphan_count;
  END IF;
END $$;

-- Step 6: Every row now has a storeId — enforce it.
ALTER TABLE "product" ALTER COLUMN "storeId" SET NOT NULL;
ALTER TABLE "product_variant" ALTER COLUMN "storeId" SET NOT NULL;

-- Step 7: Replace global uniqueness with store-scoped uniqueness.
-- `product_slug_key` / `product_variant_sku_key` are plain unique indexes
-- here (not table constraints), same as category_name_key before it.
DROP INDEX IF EXISTS "product_slug_key";
DROP INDEX IF EXISTS "product_variant_sku_key";

-- Step 8: Foreign keys and store-scoped indexes.
ALTER TABLE "product" ADD CONSTRAINT "product_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_variant" ADD CONSTRAINT "product_variant_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "product_storeId_idx" ON "product"("storeId");
CREATE INDEX "product_variant_storeId_idx" ON "product_variant"("storeId");
CREATE UNIQUE INDEX "product_storeId_slug_key" ON "product"("storeId", "slug");
CREATE UNIQUE INDEX "product_variant_storeId_sku_key" ON "product_variant"("storeId", "sku");
