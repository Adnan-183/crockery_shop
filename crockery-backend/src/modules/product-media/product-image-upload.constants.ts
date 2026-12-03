/** Image types a merchant may upload, with the file extensions each may carry. */
export const UPLOAD_IMAGE_TYPES = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/avif': ['avif'],
  'image/gif': ['gif'],
} as const satisfies Record<string, readonly string[]>;

export type UploadImageType = keyof typeof UPLOAD_IMAGE_TYPES;
export const UPLOAD_IMAGE_CONTENT_TYPES = Object.keys(
  UPLOAD_IMAGE_TYPES,
) as UploadImageType[];

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** A client token only has to last until the browser has sent the file. */
export const UPLOAD_TOKEN_TTL_MS = 10 * 60 * 1000;

/** Where a store's product images live in the Blob store. Never shared between stores. */
export const productImagePrefix = (storeId: string) =>
  `stores/${storeId}/products/`;
