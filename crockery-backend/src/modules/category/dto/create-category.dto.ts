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

export class CreateCategoryDto {
  @ApiProperty({ example: "Men's Clothing" })
  @IsString({ message: 'Category name must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Category name is required' })
  name!: string;

  @ApiProperty({
    example: 'mens-clothing',
    description: 'Unique (per store) URL slug — lowercase alphanumeric and hyphens',
  })
  @IsString({ message: 'Category slug must be a string' })
  @TrimLowercase()
  @IsNotEmpty({ message: 'Category slug is required' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  slug!: string;

  @ApiProperty({
    required: false,
    nullable: true,
    example: "Category for men's clothing",
    description: 'Blank/whitespace is stored as no description',
  })
  @IsOptional()
  @IsString({ message: 'Description must be a string' })
  @TrimToNull()
  description?: string | null;

  @ApiProperty({
    required: false,
    nullable: true,
    example: 'https://cdn.example.com/categories/mens-clothing.png',
    description: 'http(s) URL only. Blank/whitespace is stored as no image.',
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
    description: 'Parent category ID. Must belong to the same store.',
  })
  @IsOptional()
  @IsString({ message: 'Parent category ID must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Parent category ID cannot be blank' })
  parentId?: string | null;

  @ApiProperty({ required: false, default: true })
  @ValidateWhenPresent()
  @ToBoolean()
  @IsBoolean({ message: 'isActive must be a boolean' })
  isActive?: boolean;

  @ApiProperty({ required: false, default: 0, minimum: 0, maximum: POSTGRES_INT_MAX })
  @ValidateWhenPresent()
  @ToInteger()
  @IsInt({ message: 'sortOrder must be an integer' })
  @Min(0, { message: 'sortOrder must not be less than 0' })
  @Max(POSTGRES_INT_MAX, { message: `sortOrder must not be greater than ${POSTGRES_INT_MAX}` })
  sortOrder?: number;
}
