-- Make Category tenant-scoped (store-owned resource).
--
-- Categories predate the Store/tenant foundation, so this migration stages
-- the change safely instead of adding a required storeId column directly:
--   1. Ensure a "Legacy Store" exists to own pre-existing categories.
--   2. Add the new columns as nullable.
--   3. Backfill storeId + slug on existing rows.
--   4. Enforce NOT NULL once every row has a value.
--   5. Drop the old global-uniqueness constraint on name.
--   6. Add the store/parent foreign keys and the new store-scoped indexes.

-- Step 1: Ensure a Legacy Store exists to own any pre-existing categories.
-- Owned by the earliest SuperAdmin user, mirroring how StoreService normally
-- creates a Store + OWNER StoreUser + StoreSettings together.
DO $$
DECLARE
  legacy_store_id TEXT := 'aa5ca6a5-f2ed-4a07-8b9a-36b611500898';
  legacy_owner_id TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM "category") AND NOT EXISTS (SELECT 1 FROM "store") THEN
    SELECT u.id INTO legacy_owner_id
    FROM "user" u
    JOIN "role" r ON r.id = u."roleId"
    WHERE r.name = 'SuperAdmin'
    ORDER BY u."createdAt" ASC
    LIMIT 1;

    IF legacy_owner_id IS NULL THEN
      RAISE EXCEPTION 'Cannot create Legacy Store: no SuperAdmin user found to own it';
    END IF;

    INSERT INTO "store" (id, name, slug, description, "isActive", "ownerId", "createdAt", "updatedAt")
    VALUES (
      legacy_store_id,
      'Legacy Store',
      'legacy-store',
      'Automatically created to hold categories that existed before multi-tenancy.',
      true,
      legacy_owner_id,
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    );

    INSERT INTO "store_user" (id, "storeId", "userId", "storeRole", "createdAt", "updatedAt")
    VALUES (
      '21dab59f-3549-455d-af5e-652e6e5167fc',
      legacy_store_id,
      legacy_owner_id,
      'OWNER',
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    );

    INSERT INTO "store_settings" (id, "storeId", currency, timezone, "createdAt", "updatedAt")
    VALUES (
      '4830e897-d31c-4a69-8539-638919524487',
      legacy_store_id,
      'PKR',
      'Asia/Karachi',
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    );
  END IF;
END $$;

-- Step 2: Add new columns as nullable (storeId/slug) so existing rows survive.
ALTER TABLE "category" ADD COLUMN "storeId" TEXT;
ALTER TABLE "category" ADD COLUMN "slug" TEXT;
ALTER TABLE "category" ADD COLUMN "imageUrl" TEXT;
ALTER TABLE "category" ADD COLUMN "parentId" TEXT;
ALTER TABLE "category" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "category" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- Step 3: Backfill storeId (Legacy Store) and a slug derived from name.
UPDATE "category" c
SET "storeId" = (SELECT id FROM "store" WHERE slug = 'legacy-store')
WHERE c."storeId" IS NULL;

UPDATE "category"
SET "slug" = regexp_replace(regexp_replace(lower(trim(name)), '[^a-z0-9]+', '-', 'g'), '(^-|-$)', '', 'g')
WHERE "slug" IS NULL;

-- Step 4: Every row must now have a storeId and slug — enforce it.
ALTER TABLE "category" ALTER COLUMN "storeId" SET NOT NULL;
ALTER TABLE "category" ALTER COLUMN "slug" SET NOT NULL;

-- Step 5: Replace global uniqueness with store-scoped uniqueness.
-- `category_name_key` is a plain unique index (not a table constraint) here.
DROP INDEX IF EXISTS "category_name_key";

-- Step 6: Foreign keys and store-scoped indexes.
ALTER TABLE "category" ADD CONSTRAINT "category_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category" ADD CONSTRAINT "category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "category_storeId_idx" ON "category"("storeId");
CREATE INDEX "category_parentId_idx" ON "category"("parentId");
CREATE UNIQUE INDEX "category_storeId_name_key" ON "category"("storeId", "name");
CREATE UNIQUE INDEX "category_storeId_slug_key" ON "category"("storeId", "slug");
