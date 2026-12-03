import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Trim, TrimToNull } from '../../../core/validation';
import { CreateProductVariantDto } from './create-product-variant.dto';

export class CreateProductDto {
  @ApiProperty({ example: 'iPhone 13' })
  @IsString({ message: 'Product name must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Product name is required' })
  title!: string;

  @ApiProperty({
    example: 'Latest model of iPhone',
    required: false,
    nullable: true,
    description: 'Optional. Blank is stored as no description.',
  })
  @IsOptional()
  @IsString({ message: 'Description must be a string' })
  @TrimToNull()
  description?: string | null;

  @ApiProperty({ example: '34qdfas324dfas342134asf32' })
  @IsString({ message: 'Category ID must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Category ID is required' })
  categoryId!: string;

  @ApiProperty({
    type: [CreateProductVariantDto],
    required: true,
    description: 'At least one variant is required: the variant is the purchasable unit (SKU, price, inventory).',
    example: [
      {
        name: 'Red - 128GB',
        price: 1200,
        sku: 'IPH13-RED-128',
        size: '128GB',
        color: 'Red',
        discount: 10,
        stock: 10,
      },
    ],
  })
  @IsArray({ message: 'Product variants must be an array' })
  @ArrayMinSize(1, { message: 'At least one product variant is required' })
  @ValidateNested({ each: true })
  @Type(() => CreateProductVariantDto)
  productVariants!: CreateProductVariantDto[];
}
