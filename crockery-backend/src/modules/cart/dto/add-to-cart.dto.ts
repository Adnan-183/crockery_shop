import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';

export const MAX_CART_ITEM_QUANTITY = 999;

export class AddItemToCart {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  @IsNotEmpty({ message: 'Product variant ID is required' })
  @IsString({ message: 'Product variant ID must be a string' })
  productVariantId!: string;

  @ApiProperty({ example: 2, minimum: 1, maximum: MAX_CART_ITEM_QUANTITY })
  @Type(() => Number)
  @IsInt({ message: 'Quantity must be an integer' })
  @Min(1, { message: 'Quantity must be at least 1' })
  @Max(MAX_CART_ITEM_QUANTITY, {
    message: `Quantity must not exceed ${MAX_CART_ITEM_QUANTITY}`,
  })
  quantity!: number;
}
