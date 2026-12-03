import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';
import { AddItemToCart, MAX_CART_ITEM_QUANTITY } from './add-to-cart.dto';

export class UpdateCartDto extends PartialType(AddItemToCart) {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  @IsNotEmpty({ message: 'Cart Item ID is required' })
  @IsString({ message: 'Cart Item ID must be a string' })
  cartItemId!: string;
}

export class UpdateStorefrontCartItemDto {
  @ApiProperty({ example: 4, minimum: 1, maximum: MAX_CART_ITEM_QUANTITY })
  @Type(() => Number)
  @IsInt({ message: 'Quantity must be an integer' })
  @Min(1, { message: 'Quantity must be at least 1' })
  @Max(MAX_CART_ITEM_QUANTITY, {
    message: `Quantity must not exceed ${MAX_CART_ITEM_QUANTITY}`,
  })
  quantity!: number;
}
