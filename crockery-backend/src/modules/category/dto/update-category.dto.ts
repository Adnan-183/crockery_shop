import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  HTTP_URL_OPTIONS,
  MAX_URL_LENGTH,
  POSTGRES_INT_MAX,
  ToBoolean,
  ToInteger,
  Trim,
  TrimLowercase,
  TrimToNull,
  ValidateWhenPresent,
} from '../../../core/validation';

/**
 * PATCH semantics: an omitted field is left unchanged. Only description,
 * imageUrl and parentId accept an explicit null (which clears them);
 * name, slug, isActive and sortOrder must be valid values if sent.
 */
export class UpdateCategoryDto {
  @ApiProperty({ required: false, example: "Men's Clothing" })
  @ValidateWhenPresent()
  @IsString({ message: 'Category name must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Category name cannot be empty' })
  name?: string;

  @ApiProperty({
    required: false,
    example: 'mens-clothing',
    description: 'Unique (per store) URL slug — lowercase alphanumeric and hyphens',
  })
  @ValidateWhenPresent()
  @IsString({ message: 'Category slug must be a string' })
  @TrimLowercase()
  @IsNotEmpty({ message: 'Category slug cannot be empty' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  slug?: string;

  @ApiProperty({
    required: false,
    nullable: true,
    description: 'null or blank/whitespace clears the description',
  })
  @IsOptional()
  @IsString({ message: 'Description must be a string' })
  @TrimToNull()
  description?: string | null;

  @ApiProperty({
    required: false,
    nullable: true,
    description: 'http(s) URL only. null or blank/whitespace clears the image.',
  })
  @IsOptional()
  @IsString({ message: 'Image URL must be a string' })
  @TrimToNull()
  @MaxLength(MAX_URL_LENGTH, { message: `Image URL must be at most ${MAX_URL_LENGTH} characters` })
  @IsUrl(HTTP_URL_OPTIONS, { message: 'Image URL must be a valid http(s) URL' })
  imageUrl?: string | null;

  @ApiProperty({
    required: false,
    nullable: true,
    description: 'Parent category ID (same store). null makes it a root category.',
  })
  @IsOptional()
  @IsString({ message: 'Parent category ID must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Parent category ID cannot be blank' })
  parentId?: string | null;

  @ApiProperty({ required: false })
  @ValidateWhenPresent()
  @ToBoolean()
  @IsBoolean({ message: 'isActive must be a boolean' })
  isActive?: boolean;

  @ApiProperty({ required: false, minimum: 0, maximum: POSTGRES_INT_MAX })
  @ValidateWhenPresent()
  @ToInteger()
  @IsInt({ message: 'sortOrder must be an integer' })
  @Min(0, { message: 'sortOrder must not be less than 0' })
  @Max(POSTGRES_INT_MAX, { message: `sortOrder must not be greater than ${POSTGRES_INT_MAX}` })
  sortOrder?: number;
}
