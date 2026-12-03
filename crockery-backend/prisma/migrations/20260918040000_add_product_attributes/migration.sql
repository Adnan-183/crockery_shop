-- Add a flexible, store-scoped product attribute system: Attribute,
-- AttributeValue, and the ProductVariant <-> AttributeValue join table.
--
-- Purely additive: no existing table (Product, ProductVariant, its
-- size/color/stock columns) is modified. Existing variants are left as-is
-- and are not backfilled into attributes in this migration.
--
-- AttributeValue -> ProductVariantAttribute uses ON DELETE RESTRICT so an
-- AttributeValue actively used by a variant cannot be deleted out from
-- under it. ProductVariant -> ProductVariantAttribute uses ON DELETE
-- CASCADE so deleting a variant cleans up its own join rows.

-- CreateTable
CREATE TABLE "attribute" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attribute_value" (
    "id" TEXT NOT NULL,
    "attributeId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attribute_value_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variant_attribute" (
    "id" TEXT NOT NULL,
    "productVariantId" TEXT NOT NULL,
    "attributeValueId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_variant_attribute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attribute_storeId_idx" ON "attribute"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "attribute_storeId_name_key" ON "attribute"("storeId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "attribute_storeId_slug_key" ON "attribute"("storeId", "slug");

-- CreateIndex
CREATE INDEX "attribute_value_attributeId_idx" ON "attribute_value"("attributeId");

-- CreateIndex
CREATE UNIQUE INDEX "attribute_value_attributeId_value_key" ON "attribute_value"("attributeId", "value");

-- CreateIndex
CREATE UNIQUE INDEX "attribute_value_attributeId_slug_key" ON "attribute_value"("attributeId", "slug");

-- CreateIndex
CREATE INDEX "product_variant_attribute_productVariantId_idx" ON "product_variant_attribute"("productVariantId");

-- CreateIndex
CREATE INDEX "product_variant_attribute_attributeValueId_idx" ON "product_variant_attribute"("attributeValueId");

-- CreateIndex
CREATE UNIQUE INDEX "product_variant_attribute_productVariantId_attributeValueId_key" ON "product_variant_attribute"("productVariantId", "attributeValueId");

-- AddForeignKey
ALTER TABLE "attribute" ADD CONSTRAINT "attribute_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attribute_value" ADD CONSTRAINT "attribute_value_attributeId_fkey" FOREIGN KEY ("attributeId") REFERENCES "attribute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variant_attribute" ADD CONSTRAINT "product_variant_attribute_productVariantId_fkey" FOREIGN KEY ("productVariantId") REFERENCES "product_variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variant_attribute" ADD CONSTRAINT "product_variant_attribute_attributeValueId_fkey" FOREIGN KEY ("attributeValueId") REFERENCES "attribute_value"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
