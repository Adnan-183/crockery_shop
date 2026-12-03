import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { HTTP_URL_OPTIONS } from '../../../core/validation';
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_IMAGE_CONTENT_TYPES,
} from '../product-image-upload.constants';
import { trimString } from './create-product-media.dto';

/**
 * What the browser says about the file it is about to upload. Only used to
 * pick the token's limits: Vercel Blob itself enforces the type and size the
 * token allows, so a client that lies here gets its upload rejected there.
 */
export class CreateProductImageUploadDto {
  @ApiProperty({ example: 'blue-shirt-front.jpg' })
  @IsString({ message: 'File name must be a string' })
  @Transform(trimString)
  @IsNotEmpty({ message: 'File name is required' })
  @MaxLength(255)
  filename!: string;

  @ApiProperty({ enum: UPLOAD_IMAGE_CONTENT_TYPES, example: 'image/jpeg' })
  @IsIn(UPLOAD_IMAGE_CONTENT_TYPES, {
    message: 'Only JPEG, PNG, WebP, AVIF or GIF images can be uploaded.',
  })
  contentType!: string;

  @ApiProperty({
    example: 245_760,
    description: `Bytes; at most ${MAX_UPLOAD_BYTES}`,
  })
  @IsInt({ message: 'File size must be a whole number of bytes' })
  @Min(1, { message: 'The file is empty' })
  @Max(MAX_UPLOAD_BYTES, { message: 'Images can be at most 5 MB.' })
  size!: number;
}

/** An uploaded image that was never saved to a product (removed from the form, or the form was left). */
export class DiscardProductImageUploadDto {
  @ApiProperty({
    example:
      'https://abc.public.blob.vercel-storage.com/stores/s1/products/x.jpg',
  })
  @IsString()
  @MaxLength(2048)
  @IsUrl(HTTP_URL_OPTIONS, { message: 'url must be a valid http(s) URL' })
  url!: string;
}
