import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { escapeLikePattern } from '../../core/validation';
import { PrismaService } from '../../database/prisma.service';
import { StoreService } from '../store/store.service';
import { InventoryService } from '../inventory/inventory.service';
import {
  ADMIN_MEDIA_COVER_INCLUDE,
  ADMIN_MEDIA_GALLERY_INCLUDE,
  PUBLIC_MEDIA_COVER_SELECT,
  PUBLIC_MEDIA_GALLERY_SELECT,
} from '../product-media/product-media.constants';
import {
  CreateProductDto,
  CreateProductVariantDto,
  GetProductsDto,
  UpdateProductDto,
  UpdateProductVariantDto,
} from './dto';

const VARIANT_ATTRIBUTE_INCLUDE = {
  attributes: {
    include: { attributeValue: { include: { attribute: true } } },
  },
} as const;

const ADMIN_VARIANT_INCLUDE = {
  ...VARIANT_ATTRIBUTE_INCLUDE,
} as const;

// Detail/mutation responses carry the full gallery; list responses only the cover image
// (single batched relation query — no per-product lookups).
const ADMIN_PRODUCT_DETAIL_INCLUDE = {
  variants: { include: ADMIN_VARIANT_INCLUDE },
  category: true,
  media: ADMIN_MEDIA_GALLERY_INCLUDE,
} as const;

const ADMIN_PRODUCT_LIST_INCLUDE = {
  variants: { include: ADMIN_VARIANT_INCLUDE },
  category: true,
  media: ADMIN_MEDIA_COVER_INCLUDE,
} as const;

const PUBLIC_VARIANT_SELECT = {
  id: true,
  name: true,
  price: true,
  discount: true,
  size: true,
  color: true,
  stock: true,
  sku: true,
  attributes: {
    select: {
      attributeValue: {
        select: { value: true, attribute: { select: { name: true } } },
      },
    },
  },
} as const;

const PUBLIC_PRODUCT_BASE_SELECT = {
  id: true,
  name: true,
  description: true,
  slug: true,
  categoryId: true,
  createdAt: true,
  variants: { select: PUBLIC_VARIANT_SELECT },
} as const;

const PUBLIC_PRODUCT_LIST_SELECT = {
  ...PUBLIC_PRODUCT_BASE_SELECT,
  media: PUBLIC_MEDIA_COVER_SELECT,
} as const;

const PUBLIC_PRODUCT_DETAIL_SELECT = {
  ...PUBLIC_PRODUCT_BASE_SELECT,
  media: PUBLIC_MEDIA_GALLERY_SELECT,
} as const;

interface PublicProductQuery {
  page?: number;
  limit?: number;
  search?: string;
  categorySlug?: string;
}

@Injectable()
export class ProductService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeService: StoreService,
    private readonly inventoryService: InventoryService,
  ) {}

  async create(storeId: string, dto: CreateProductDto) {
    await this.assertCategoryBelongsToStore(storeId, dto.categoryId);

    const slug = await this.resolveSlug(storeId, dto.title);

    const preparedVariants = await Promise.all(
      dto.productVariants.map(async (variant) => {
        const { attributeValueIds, ...fields } = variant;
        const resolvedIds = attributeValueIds
          ? await this.resolveAttributeValueIds(storeId, attributeValueIds)
          : [];
        return { fields, resolvedIds };
      }),
    );
    this.assertNoDuplicateCombinationsWithinBatch(
      preparedVariants.map((v) => v.resolvedIds),
    );

    try {
      const product = await this.prisma.$transaction(async (tx) => {
        const createdProduct = await tx.product.create({
          data: {
            storeId,
            name: dto.title,
            description: dto.description,
            categoryId: dto.categoryId,
            slug,
          },
        });

        for (const { fields, resolvedIds } of preparedVariants) {
          const createdVariant = await tx.productVariant.create({
            data: { ...fields, storeId, productId: createdProduct.id },
          });

          await this.inventoryService.createInitialInventory(tx, {
            storeId,
            productVariantId: createdVariant.id,
            initialQuantity: fields.stock,
          });

          if (resolvedIds.length > 0) {
            await tx.productVariantAttribute.createMany({
              data: resolvedIds.map((attributeValueId) => ({
                productVariantId: createdVariant.id,
                attributeValueId,
              })),
            });
          }
        }

        return tx.product.findUnique({
          where: { id: createdProduct.id },
          include: ADMIN_PRODUCT_DETAIL_INCLUDE,
        });
      });

      return { message: 'Product created successfully', data: this.formatProduct(product) };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async findAll(storeId: string, query: GetProductsDto) {
    const { page = 1, limit = 10, search = '', sortOrder = 'desc' } = query;
    const skip = (page - 1) * limit;

    const where: any = {
      storeId,
      isDeleted: false,
      name: { contains: escapeLikePattern(search), mode: 'insensitive' },
    };

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: sortOrder },
        include: ADMIN_PRODUCT_LIST_INCLUDE,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      message: 'Products retrieved successfully',
      data: products.map((p) => this.formatProduct(p)),
      pagination: {
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: page,
        pageSize: limit,
      },
    };
  }

  async findOne(storeId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId, isDeleted: false },
      include: ADMIN_PRODUCT_DETAIL_INCLUDE,
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return { message: 'Product retrieved successfully', data: this.formatProduct(product) };
  }

  async update(storeId: string, productId: string, dto: UpdateProductDto) {
    await this.findStoreProductOrThrow(storeId, productId);

    if (dto.categoryId !== undefined) {
      await this.assertCategoryBelongsToStore(storeId, dto.categoryId);
    }

    try {
      const updated = await this.prisma.product.update({
        where: { id: productId },
        data: {
          name: dto.name,
          description: dto.description,
          categoryId: dto.categoryId,
        },
        include: ADMIN_PRODUCT_DETAIL_INCLUDE,
      });

      return { message: 'Product updated successfully', data: this.formatProduct(updated) };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(storeId: string, productId: string) {
    await this.findStoreProductOrThrow(storeId, productId);

    await this.prisma.product.update({
      where: { id: productId },
      data: { isDeleted: true },
    });

    return { message: 'Product deleted successfully' };
  }

  // ---------------------------------------------------------------------
  // Variants
  // ---------------------------------------------------------------------

  async addVariant(
    storeId: string,
    productId: string,
    dto: CreateProductVariantDto,
  ) {
    await this.findStoreProductOrThrow(storeId, productId);

    const { attributeValueIds, ...fields } = dto;
    const resolvedIds = attributeValueIds
      ? await this.resolveAttributeValueIds(storeId, attributeValueIds)
      : [];

    if (resolvedIds.length > 0) {
      await this.assertNoDuplicateCombinationAgainstExisting(productId, resolvedIds);
    }

    try {
      const variant = await this.prisma.$transaction(async (tx) => {
        const created = await tx.productVariant.create({
          data: { ...fields, storeId, productId },
        });

        await this.inventoryService.createInitialInventory(tx, {
          storeId,
          productVariantId: created.id,
          initialQuantity: fields.stock,
        });

        if (resolvedIds.length > 0) {
          await tx.productVariantAttribute.createMany({
            data: resolvedIds.map((attributeValueId) => ({
              productVariantId: created.id,
              attributeValueId,
            })),
          });
        }

        return tx.productVariant.findUnique({
          where: { id: created.id },
          include: ADMIN_VARIANT_INCLUDE,
        });
      });

      return {
        message: 'Product variant created successfully',
        data: this.formatVariant(variant),
      };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async updateVariant(
    storeId: string,
    productId: string,
    variantId: string,
    dto: UpdateProductVariantDto,
  ) {
    await this.findStoreProductOrThrow(storeId, productId);
    await this.findStoreVariantOrThrow(storeId, productId, variantId);

    const { attributeValueIds, ...fields } = dto;

    let resolvedIds: string[] | undefined;
    if (attributeValueIds !== undefined) {
      resolvedIds = await this.resolveAttributeValueIds(storeId, attributeValueIds);
      if (resolvedIds.length > 0) {
        await this.assertNoDuplicateCombinationAgainstExisting(
          productId,
          resolvedIds,
          variantId,
        );
      }
    }

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.productVariant.update({
          where: { id: variantId },
          data: {
            name: fields.name,
            price: fields.price,
            sku: fields.sku,
            discount: fields.discount,
            size: fields.size,
            color: fields.color,
          },
        });

        if (resolvedIds !== undefined) {
          await tx.productVariantAttribute.deleteMany({
            where: { productVariantId: variantId },
          });

          if (resolvedIds.length > 0) {
            await tx.productVariantAttribute.createMany({
              data: resolvedIds.map((attributeValueId) => ({
                productVariantId: variantId,
                attributeValueId,
              })),
            });
          }
        }

        return tx.productVariant.findUnique({
          where: { id: variantId },
          include: ADMIN_VARIANT_INCLUDE,
        });
      });

      return {
        message: 'Product variant updated successfully',
        data: this.formatVariant(updated),
      };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async removeVariant(storeId: string, productId: string, variantId: string) {
    await this.findStoreProductOrThrow(storeId, productId);
    await this.findStoreVariantOrThrow(storeId, productId, variantId);

    try {
      await this.prisma.productVariant.delete({ where: { id: variantId } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2003' || error.code === 'P2014')
      ) {
        throw new ConflictException(
          'Cannot delete this variant because it is referenced by existing cart data',
        );
      }
      throw error;
    }

    return { message: 'Product variant deleted successfully' };
  }

  // ---------------------------------------------------------------------
  // Public storefront
  // ---------------------------------------------------------------------

  async findAllPublic(storeSlug: string, query: PublicProductQuery) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const { page = 1, limit = 20, search = '', categorySlug } = query;
    const skip = (page - 1) * limit;

    const where: any = {
      storeId: store.id,
      isDeleted: false,
      name: { contains: escapeLikePattern(search), mode: 'insensitive' },
      // Products in inactive categories are never public.
      category: { isActive: true },
    };

    if (categorySlug) {
      const category = await this.prisma.category.findFirst({
        where: { storeId: store.id, slug: categorySlug, isActive: true },
        select: { id: true },
      });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      where.categoryId = category.id;
    }

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: PUBLIC_PRODUCT_LIST_SELECT,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      message: 'Products retrieved successfully',
      data: products.map((p) => this.formatPublicProduct(p)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOnePublicBySlug(storeSlug: string, slug: string) {
    const store = await this.storeService.findActiveBySlug(storeSlug);

    const product = await this.prisma.product.findFirst({
      where: { storeId: store.id, slug, isDeleted: false },
      select: PUBLIC_PRODUCT_DETAIL_SELECT,
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return { message: 'Product retrieved successfully', data: this.formatPublicProduct(product) };
  }

  // ---------------------------------------------------------------------
  // Attribute assignment helpers
  // ---------------------------------------------------------------------

  private async resolveAttributeValueIds(
    storeId: string,
    attributeValueIds: string[],
  ): Promise<string[]> {
    if (attributeValueIds.length === 0) return [];

    const uniqueIds = new Set(attributeValueIds);
    if (uniqueIds.size !== attributeValueIds.length) {
      throw new ConflictException('Duplicate attribute value IDs supplied');
    }

    const values = await this.prisma.attributeValue.findMany({
      where: { id: { in: attributeValueIds } },
      include: { attribute: true },
    });

    if (values.length !== attributeValueIds.length) {
      throw new NotFoundException('One or more attribute values not found');
    }

    const attributeIdsSeen = new Set<string>();
    for (const value of values) {
      if (value.attribute.storeId !== storeId) {
        throw new NotFoundException('One or more attribute values not found');
      }
      if (attributeIdsSeen.has(value.attributeId)) {
        throw new ConflictException(
          'Only one value per attribute may be assigned to a variant',
        );
      }
      attributeIdsSeen.add(value.attributeId);
    }

    return attributeValueIds;
  }

  private combinationKey(attributeValueIds: string[]): string {
    return [...attributeValueIds].sort().join('|');
  }

  private assertNoDuplicateCombinationsWithinBatch(idSets: string[][]) {
    const seen = new Set<string>();
    for (const ids of idSets) {
      if (ids.length === 0) continue;
      const key = this.combinationKey(ids);
      if (seen.has(key)) {
        throw new ConflictException(
          'Duplicate attribute combination among submitted variants',
        );
      }
      seen.add(key);
    }
  }

  private async assertNoDuplicateCombinationAgainstExisting(
    productId: string,
    attributeValueIds: string[],
    excludeVariantId?: string,
  ) {
    if (attributeValueIds.length === 0) return;

    const key = this.combinationKey(attributeValueIds);

    const existingVariants = await this.prisma.productVariant.findMany({
      where: {
        productId,
        ...(excludeVariantId ? { id: { not: excludeVariantId } } : {}),
      },
      include: { attributes: { select: { attributeValueId: true } } },
    });

    const collision = existingVariants.some(
      (variant) =>
        this.combinationKey(variant.attributes.map((a) => a.attributeValueId)) === key,
    );

    if (collision) {
      throw new ConflictException(
        'A variant with this exact attribute combination already exists for this product',
      );
    }
  }

  // ---------------------------------------------------------------------
  // Response shaping
  // ---------------------------------------------------------------------

  private formatVariant(variant: any) {
    if (!variant) return variant;
    const { attributes, ...rest } = variant;
    return {
      ...rest,
      attributes: (attributes ?? []).map((pva: any) => ({
        attribute: {
          id: pva.attributeValue.attribute.id,
          name: pva.attributeValue.attribute.name,
          slug: pva.attributeValue.attribute.slug,
        },
        value: {
          id: pva.attributeValue.id,
          value: pva.attributeValue.value,
          slug: pva.attributeValue.slug,
        },
      })),
    };
  }

  private formatProduct(product: any) {
    if (!product) return product;
    const { variants, ...rest } = product;
    return {
      ...rest,
      variants: (variants ?? []).map((v: any) => this.formatVariant(v)),
    };
  }

  private formatPublicVariant(variant: any) {
    const { attributes, ...rest } = variant;
    return {
      ...rest,
      attributes: (attributes ?? []).map((pva: any) => ({
        name: pva.attributeValue.attribute.name,
        value: pva.attributeValue.value,
      })),
    };
  }

  private formatPublicProduct(product: any) {
    const { variants, ...rest } = product;
    return {
      ...rest,
      variants: (variants ?? []).map((v: any) => this.formatPublicVariant(v)),
    };
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  /**
   * Human-readable slug when the title has usable Latin letters/digits (accents are folded: "Café" -> "cafe").
   * Titles with none (e.g. Urdu/Chinese-only) fall back to "product-<8 hex chars>", checked for uniqueness
   * within the store, so they never collapse to an empty slug that would collide with the next such product.
   */
  private slugify(title: string): string {
    return title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private async resolveSlug(storeId: string, title: string): Promise<string> {
    const slug = this.slugify(title);
    if (slug) return slug;

    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = `product-${randomBytes(4).toString('hex')}`;
      const taken = await this.prisma.product.findFirst({
        where: { storeId, slug: candidate },
        select: { id: true },
      });
      if (!taken) return candidate;
    }

    throw new ConflictException('Could not generate a unique product slug. Please try again.');
  }

  private async findStoreProductOrThrow(storeId: string, productId: string) {
    // A soft-deleted product is invisible to every store route (404), so it cannot be edited or gain/modify variants.
    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId, isDeleted: false },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return product;
  }

  private async findStoreVariantOrThrow(
    storeId: string,
    productId: string,
    variantId: string,
  ) {
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId, storeId },
    });

    if (!variant) {
      throw new NotFoundException('Product variant not found');
    }

    return variant;
  }

  private async assertCategoryBelongsToStore(storeId: string, categoryId: string) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, storeId },
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        const detail = JSON.stringify(error.meta ?? {});
        if (detail.includes('sku')) {
          throw new ConflictException('A variant with this SKU already exists in this store');
        }
        if (detail.includes('slug')) {
          throw new ConflictException('A product with this name/slug already exists in this store');
        }
        throw new ConflictException(
          'A product or variant with this slug/SKU already exists in this store',
        );
      }
      if (error.code === 'P2003') {
        throw new NotFoundException('Category not found');
      }
    }
    throw error;
  }
}
