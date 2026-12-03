import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { del } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { randomUUID } from 'node:crypto';
import {
  MAX_UPLOAD_BYTES,
  productImagePrefix,
  UPLOAD_IMAGE_TYPES,
  UPLOAD_TOKEN_TTL_MS,
  type UploadImageType,
} from './product-image-upload.constants';

export interface UploadTicket {
  /** Exact pathname the token is valid for; the browser uploads to this and nothing else. */
  pathname: string;
  /** Short-lived Vercel Blob client token, bound to `pathname`, the type and the size limit. */
  clientToken: string;
  contentType: UploadImageType;
  maximumSizeInBytes: number;
  expiresAt: string;
}

/**
 * Product image storage on Vercel Blob. The read/write token stays here: the
 * browser only ever gets a client token for ONE pathname under its store's
 * prefix, valid for one image type and size, for a few minutes, and unable to
 * overwrite anything. The bytes then go straight from the browser to Blob.
 *
 * Without BLOB_READ_WRITE_TOKEN uploads are refused (503) and nothing is ever
 * deleted; URL-based media keeps working.
 */
@Injectable()
export class ProductMediaStorage {
  private readonly logger = new Logger(ProductMediaStorage.name);
  private readonly token: string;
  /** Public hostname of this Blob store, e.g. abc123.public.blob.vercel-storage.com. */
  private readonly publicHost: string | null;

  constructor(config: ConfigService) {
    this.token = (config.get<string>('BLOB_READ_WRITE_TOKEN') ?? '').trim();
    // vercel_blob_rw_<storeId>_<secret>: the same parsing the SDK does.
    const storeId = this.token.split('_')[3] ?? '';
    this.publicHost = storeId
      ? `${storeId.toLowerCase()}.public.blob.vercel-storage.com`
      : null;
  }

  get isConfigured(): boolean {
    return this.publicHost !== null;
  }

  async createUploadTicket(
    storeId: string,
    file: { filename: string; contentType: string; size: number },
  ): Promise<UploadTicket> {
    if (!this.isConfigured) {
      throw new ServiceUnavailableException(
        'Image uploads are not set up on this server yet.',
      );
    }
    const contentType = this.checkFile(file);
    const extension = UPLOAD_IMAGE_TYPES[contentType][0];
    const pathname = `${productImagePrefix(storeId)}${randomUUID()}.${extension}`;
    const validUntil = Date.now() + UPLOAD_TOKEN_TTL_MS;

    const clientToken = await generateClientTokenFromReadWriteToken({
      token: this.token,
      pathname,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: MAX_UPLOAD_BYTES,
      validUntil,
      addRandomSuffix: false,
      allowOverwrite: false,
    });

    return {
      pathname,
      clientToken,
      contentType,
      maximumSizeInBytes: MAX_UPLOAD_BYTES,
      expiresAt: new Date(validUntil).toISOString(),
    };
  }

  /** True when `url` points into THIS Blob store (any store's folder). */
  isBlobUrl(url: string): boolean {
    const parsed = parse(url);
    return !!parsed && !!this.publicHost && parsed.hostname === this.publicHost;
  }

  /** True when `url` is an image this server issued for `storeId`. */
  isStoreImageUrl(storeId: string, url: string): boolean {
    const parsed = parse(url);
    if (!parsed || !this.isBlobUrl(url) || parsed.search || parsed.hash)
      return false;
    // Issued pathnames are plain ASCII, so no decoding: anything encoded is not ours.
    const path = parsed.pathname.slice(1);
    const prefix = productImagePrefix(storeId);
    return (
      path.startsWith(prefix) &&
      /^[\w-]+\.[a-z]+$/.test(path.slice(prefix.length))
    );
  }

  /**
   * Media URLs that point into our Blob store must be one of THIS store's own
   * uploads; any other host is an external image and is accepted as before.
   */
  assertUsableMediaUrl(storeId: string, url: string): void {
    if (this.isBlobUrl(url) && !this.isStoreImageUrl(storeId, url)) {
      throw new BadRequestException(
        'This image was not uploaded to this store.',
      );
    }
  }

  /**
   * Deletes one uploaded image. Only ever called with a single URL that
   * `isStoreImageUrl` accepted for the caller's store and that no media row
   * references; failures are logged, not thrown (an orphan costs storage, a
   * thrown error here would undo nothing).
   */
  async deleteImage(storeId: string, url: string): Promise<boolean> {
    if (!this.isStoreImageUrl(storeId, url)) return false;
    try {
      await del(url, { token: this.token });
      return true;
    } catch (error) {
      this.logger.warn(
        `Could not delete product image ${new URL(url).pathname}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  private checkFile(file: {
    filename: string;
    contentType: string;
    size: number;
  }): UploadImageType {
    const contentType = file.contentType.toLowerCase() as UploadImageType;
    const extensions: readonly string[] | undefined =
      UPLOAD_IMAGE_TYPES[contentType];
    if (!extensions) {
      throw new BadRequestException(
        'Only JPEG, PNG, WebP, AVIF or GIF images can be uploaded.',
      );
    }
    const extension = file.filename.toLowerCase().split('.').pop() ?? '';
    if (!file.filename.includes('.') || !extensions.includes(extension)) {
      throw new BadRequestException(
        "The file name's extension doesn't match its image type.",
      );
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('Images can be at most 5 MB.');
    }
    return contentType;
  }
}

function parse(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}
