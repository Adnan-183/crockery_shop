/**
 * Shared catalog-seeding helpers: types for seed data and a product writer that
 * mirrors what ProductService/InventoryService create (product, primary media,
 * variants, inventory and the INITIAL inventory movement).
 */
import { InventoryMovementType, Prisma } from '@prisma/client';

export const img = (id: string) =>
  `https://images.unsplash.com/photo-${id}?w=800&q=80&auto=format&fit=crop`;

export interface SeedVariant {
  size: string;
  price: number;
  discount?: number;
  color?: string;
  stock: number;
}

export interface SeedProduct {
  name: string;
  slug: string;
  category: string;
  description: string;
  image: string;
  variants: SeedVariant[];
}

export interface SeedCategory {
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
}

export function skuFor(productSlug: string, v: SeedVariant): string {
  const part = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '');
  return [part(productSlug).slice(0, 12), part(v.size), v.color ? part(v.color) : '']
    .filter(Boolean)
    .join('-');
}

/**
 * Brings an existing product (found by slug, or one of `previousSlugs`) in line with `p`, or creates it.
 * Existing variants are updated in place by position, so ids, stock and cart/order references are kept;
 * extra seed variants are created. Returns whether the product was created.
 */
export async function syncSeedProduct(
  tx: Prisma.TransactionClient,
  storeId: string,
  categoryId: string,
  p: SeedProduct,
  previousSlugs: string[] = [],
): Promise<'created' | 'updated'> {
  const existing = await tx.product.findFirst({
    where: { storeId, slug: { in: [p.slug, ...previousSlugs] } },
    include: { variants: { orderBy: { createdAt: 'asc' } }, media: { where: { isPrimary: true } } },
  });
  if (!existing) {
    await createSeedProduct(tx, storeId, categoryId, p);
    return 'created';
  }
  if (existing.variants.length > p.variants.length) {
    throw new Error(`${p.slug}: seed has fewer variants than the live product; retire extras by hand`);
  }

  await tx.product.update({
    where: { id: existing.id },
    data: { name: p.name, slug: p.slug, description: p.description, categoryId, isDeleted: false },
  });
  if (existing.media[0]) {
    await tx.productMedia.update({ where: { id: existing.media[0].id }, data: { url: p.image, altText: p.name } });
  } else {
    await tx.productMedia.create({
      data: { storeId, productId: existing.id, url: p.image, altText: p.name, sortOrder: 0, isPrimary: true },
    });
  }

  // Free the new SKUs first so renamed variants can't collide with each other.
  for (const v of existing.variants) {
    await tx.productVariant.update({ where: { id: v.id }, data: { sku: `${v.sku}-old-${v.id.slice(0, 8)}` } });
  }
  for (const [i, sv] of p.variants.entries()) {
    const data = {
      name: [p.name, sv.size !== 'Standard' ? sv.size : '', sv.color ?? ''].filter(Boolean).join(' - '),
      price: sv.price,
      discount: sv.discount ?? 0,
      sku: skuFor(p.slug, sv),
      size: sv.size,
      color: sv.color ?? null,
    };
    const v = existing.variants[i];
    if (!v) throw new Error(`${p.slug}: adding variants to an existing product is not supported by this seed`);
    await tx.productVariant.update({ where: { id: v.id }, data }); // stock is left as the merchant has it
  }
  return 'updated';
}

/** Creates one product with its primary image, variants and initial stock. */
export async function createSeedProduct(
  tx: Prisma.TransactionClient,
  storeId: string,
  categoryId: string,
  p: SeedProduct,
) {
  const product = await tx.product.create({
    data: { storeId, name: p.name, slug: p.slug, description: p.description, categoryId },
  });
  await tx.productMedia.create({
    data: { storeId, productId: product.id, url: p.image, altText: p.name, sortOrder: 0, isPrimary: true },
  });

  for (const v of p.variants) {
    const variant = await tx.productVariant.create({
      data: {
        storeId,
        productId: product.id,
        name: [p.name, v.size !== 'Standard' ? v.size : '', v.color ?? ''].filter(Boolean).join(' - '),
        price: v.price,
        discount: v.discount ?? 0,
        sku: skuFor(p.slug, v),
        size: v.size,
        color: v.color ?? null,
        stock: v.stock,
      },
    });
    // Same shape as InventoryService.createInitialInventory.
    const inventory = await tx.inventory.create({
      data: { storeId, productVariantId: variant.id, quantity: v.stock, reservedQuantity: 0 },
    });
    await tx.inventoryMovement.create({
      data: {
        storeId,
        inventoryId: inventory.id,
        type: InventoryMovementType.INITIAL,
        quantity: v.stock,
        previousQuantity: 0,
        newQuantity: v.stock,
        referenceType: 'PRODUCT_VARIANT',
        referenceId: variant.id,
        reason: 'Initial stock on variant creation',
      },
    });
  }
  return product;
}
