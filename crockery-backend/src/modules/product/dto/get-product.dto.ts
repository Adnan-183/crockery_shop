import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MAX_PAGE_SIZE, Trim } from '../../../core/validation';

export class GetProductsDto {
  @ApiProperty({ example: 1, required: false })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page must be an integer number' })
  @Min(1, { message: 'page must not be less than 1' })
  page?: number;

  @ApiProperty({ example: 10, required: false, description: `Items per page (max ${MAX_PAGE_SIZE})` })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be an integer number' })
  @Min(1, { message: 'limit must not be less than 1' })
  @Max(MAX_PAGE_SIZE, { message: `limit must not be greater than ${MAX_PAGE_SIZE}` })
  limit?: number;

  @ApiProperty({ required: false, description: 'Matched literally against the product name (case-insensitive)' })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  search?: string;

  @ApiProperty({ example: 'desc', required: false, enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}

/** Storefront listing: adds an optional category filter by slug. */
export class GetPublicProductsDto extends GetProductsDto {
  @ApiProperty({
    required: false,
    example: 'bakery',
    description: 'Only products in this active category. Unknown or inactive slug returns 404.',
  })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  categorySlug?: string;
}
