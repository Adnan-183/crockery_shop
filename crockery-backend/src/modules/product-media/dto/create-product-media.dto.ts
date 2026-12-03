import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
} from 'class-validator';
import { HTTP_URL_OPTIONS } from '../../../core/validation';

export const MEDIA_URL_OPTIONS = HTTP_URL_OPTIONS;

export const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateProductMediaDto {
  @ApiProperty({ example: 'https://cdn.example.com/products/shirt-front.jpg' })
  @IsString({ message: 'Media URL must be a string' })
  @Transform(trimString)
  @IsNotEmpty({ message: 'Media URL is required' })
  @MaxLength(2048)
  @IsUrl(MEDIA_URL_OPTIONS, { message: 'Media URL must be a valid http(s) URL' })
  url!: string;

  @ApiProperty({ required: false, example: 'Front view of the blue shirt' })
  @IsOptional()
  @IsString({ message: 'Alt text must be a string' })
  @Transform(trimString)
  @MaxLength(255)
  altText?: string;

  @ApiProperty({ required: false, example: 0, description: 'Ascending display order (default 0)' })
  @IsOptional()
  @IsInt({ message: 'Sort order must be an integer' })
  @Min(0, { message: 'Sort order must be 0 or greater' })
  sortOrder?: number;

  @ApiProperty({
    required: false,
    description:
      'Make this the primary image. The first image of a product is always primary.',
  })
  @IsOptional()
  @IsBoolean({ message: 'isPrimary must be a boolean' })
  isPrimary?: boolean;
}
