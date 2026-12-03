import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateProductImageUploadDto,
  CreateProductMediaDto,
  DiscardProductImageUploadDto,
  UpdateProductMediaDto,
} from './dto';
import { ADMIN_MEDIA_SELECT, MEDIA_ORDER_BY } from './product-media.constants';
import { ProductMediaStorage } from './product-media-storage.service';

@Injectable()
export class ProductMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ProductMediaStorage,
  ) {}

  /** A one-file upload token for this store's product images (see ProductMediaStorage). */
  async createUpload(storeId: string, dto: CreateProductImageUploadDto) {
    const ticket = await this.storage.createUploadTicket(storeId, dto);
    return { message: 'Upload authorized', data: ticket };
  }

  /**
   * Deletes an uploaded image that was never saved to a product, e.g. one the
   * merchant removed from the form before saving. Only this store's uploads,
   * one exact URL, and never while any media row still uses it.
   */
  async discardUpload(storeId: string, dto: DiscardProductImageUploadDto) {
    if (!this.storage.isStoreImageUrl(storeId, dto.url)) {
      throw new BadRequestException(
        'This image was not uploaded to this store.',
      );
    }
    const used = await this.prisma.productMedia.count({
      where: { url: dto.url },
    });
    if (used > 0) {
      throw new ConflictException(
        'This image is used by a product. Remove it from the product instead.',
      );
    }
    await this.storage.deleteImage(storeId, dto.url);
    return { message: 'Upload discarded' };
  }

  async findAll(storeId: string, productId: string) {
    await this.assertProductInStore(storeId, productId);

    const media = await this.prisma.productMedia.findMany({
      where: { productId, storeId },
      select: ADMIN_MEDIA_SELECT,
      orderBy: MEDIA_ORDER_BY,
    });

    return { message: 'Product media retrieved successfully', data: media };
  }

  /**
   * The first media item of a product is always made primary, even when
   * `isPrimary` is omitted/false. Otherwise `isPrimary: true` demotes the
   * product's current primary in the same transaction.
   */
  async create(storeId: string, productId: string, dto: CreateProductMediaDto) {
    this.storage.assertUsableMediaUrl(storeId, dto.url);
    const media = await this.prisma.$transaction(async (tx) => {
      await this.lockProductInStore(tx, storeId, productId);

      const existingCount = await tx.productMedia.count({
        where: { productId, storeId },
      });
      const makePrimary = existingCount === 0 || dto.isPrimary === true;

      if (makePrimary) {
        await this.clearPrimary(tx, storeId, productId);
      }

      return tx.productMedia.create({
        data: {
          storeId,
          productId,
          url: dto.url,
          altText: dto.altText || null,
          sortOrder: dto.sortOrder ?? 0,
          isPrimary: makePrimary,
        },
        select: ADMIN_MEDIA_SELECT,
      });
    });

    return { message: 'Product media created successfully', data: media };
  }

  async update(
    storeId: string,
    productId: string,
    mediaId: string,
    dto: UpdateProductMediaDto,
  ) {
    if (dto.url !== undefined)
      this.storage.assertUsableMediaUrl(storeId, dto.url);
    let replacedUrl = null as string | null;
    const media = await this.prisma.$transaction(async (tx) => {
      await this.lockProductInStore(tx, storeId, productId);
      const current = await this.findMediaOrThrow(
        tx,
        storeId,
        productId,
        mediaId,
      );
      if (dto.url !== undefined && dto.url !== current.url)
        replacedUrl = current.url;

      if (dto.isPrimary === false && current.isPrimary) {
        throw new BadRequestException(
          'A product must keep a primary image. Set another image as primary instead.',
        );
      }

      const promote = dto.isPrimary === true && !current.isPrimary;
      if (promote) {
        await this.clearPrimary(tx, storeId, productId);
      }

      return tx.productMedia.update({
        where: { id: mediaId },
        data: {
          url: dto.url,
          altText: dto.altText === undefined ? undefined : dto.altText || null,
          sortOrder: dto.sortOrder,
          ...(promote ? { isPrimary: true } : {}),
        },
        select: ADMIN_MEDIA_SELECT,
      });
    });

    // Only after the commit: a failed update must not lose the old image.
    if (replacedUrl) await this.releaseImage(storeId, replacedUrl);
    return { message: 'Product media updated successfully', data: media };
  }

  /**
   * Deletes the metadata row. If the deleted item was primary, the remaining
   * item with the lowest sortOrder (then oldest) is promoted. An image this
   * store uploaded is then deleted from storage, once nothing uses it.
   */
  async remove(storeId: string, productId: string, mediaId: string) {
    const removed = await this.prisma.$transaction(async (tx) => {
      await this.lockProductInStore(tx, storeId, productId);
      const current = await this.findMediaOrThrow(
        tx,
        storeId,
        productId,
        mediaId,
      );

      await tx.productMedia.delete({ where: { id: mediaId } });

      if (current.isPrimary) {
        const next = await tx.productMedia.findFirst({
          where: { productId, storeId },
          orderBy: MEDIA_ORDER_BY,
          select: { id: true },
        });
        if (next) {
          await tx.productMedia.update({
            where: { id: next.id },
            data: { isPrimary: true },
          });
        }
      }
      return current;
    });

    await this.releaseImage(storeId, removed.url);
    return { message: 'Product media deleted successfully' };
  }

  /**
   * Deletes a no-longer-used upload of this store from storage. Runs after the
   * database change committed; external image URLs and images another row
   * still uses (another product, or the same file added twice) are kept.
   */
  private async releaseImage(storeId: string, url: string) {
    if (!this.storage.isStoreImageUrl(storeId, url)) return;
    const stillUsed = await this.prisma.productMedia.count({ where: { url } });
    if (stillUsed === 0) await this.storage.deleteImage(storeId, url);
  }

  private async assertProductInStore(storeId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, storeId, isDeleted: false },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }
  }

  /**
   * Row-locks the product (scoped to the store) so concurrent media writes for
   * the same product are serialized; this makes the "one primary" invariant
   * and first-image/promotion logic race-free.
   */
  private async lockProductInStore(
    tx: Prisma.TransactionClient,
    storeId: string,
    productId: string,
  ) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "product"
      WHERE "id" = ${productId} AND "storeId" = ${storeId} AND "isDeleted" = false
      FOR UPDATE
    `;

    if (rows.length === 0) {
      throw new NotFoundException('Product not found');
    }
  }

  private async findMediaOrThrow(
    tx: Prisma.TransactionClient,
    storeId: string,
    productId: string,
    mediaId: string,
  ) {
    const media = await tx.productMedia.findFirst({
      where: { id: mediaId, productId, storeId },
    });

    if (!media) {
      throw new NotFoundException('Media not found');
    }

    return media;
  }

  private clearPrimary(
    tx: Prisma.TransactionClient,
    storeId: string,
    productId: string,
  ) {
    return tx.productMedia.updateMany({
      where: { productId, storeId, isPrimary: true },
      data: { isPrimary: false },
    });
  }
}
