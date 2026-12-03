import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  MAX_MONEY_AMOUNT,
  MAX_PERCENT,
  MONEY_DECIMAL_PLACES,
  MaxDecimalPlaces,
  ToNumber,
  Trim,
  TrimToNull,
  ValidateWhenPresent,
} from '../../../core/validation';

const NUMBER_OPTIONS = { allowNaN: false, allowInfinity: false };

/**
 * PATCH semantics: omitted = unchanged. Only color accepts an explicit null (clears it); every other field must be a
 * valid value if sent. Stock is intentionally absent — it changes only through the inventory ledger.
 */
export class UpdateProductVariantDto {
  @ApiProperty({ required: false })
  @ValidateWhenPresent()
  @IsString({ message: 'Name must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Name cannot be empty' })
  name?: string;

  @ApiProperty({ required: false, description: `0 to ${MAX_MONEY_AMOUNT}, at most ${MONEY_DECIMAL_PLACES} decimal places` })
  @ValidateWhenPresent()
  @ToNumber()
  @IsNumber(NUMBER_OPTIONS, { message: 'Price must be a finite number' })
  @MaxDecimalPlaces(MONEY_DECIMAL_PLACES, { message: `Price must have at most ${MONEY_DECIMAL_PLACES} decimal places` })
  @Min(0, { message: 'Price must not be negative' })
  @Max(MAX_MONEY_AMOUNT, { message: `Price must not be greater than ${MAX_MONEY_AMOUNT}` })
  price?: number;

  @ApiProperty({ required: false })
  @ValidateWhenPresent()
  @IsString({ message: 'SKU must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'SKU cannot be empty' })
  sku?: string;

  @ApiProperty({ example: 10, required: false, description: `Percentage off, 0 to ${MAX_PERCENT}` })
  @ValidateWhenPresent()
  @ToNumber()
  @IsNumber(NUMBER_OPTIONS, { message: 'Discount must be a finite number' })
  @MaxDecimalPlaces(MONEY_DECIMAL_PLACES, { message: `Discount must have at most ${MONEY_DECIMAL_PLACES} decimal places` })
  @Min(0, { message: 'Discount must not be negative' })
  @Max(MAX_PERCENT, { message: `Discount must not be greater than ${MAX_PERCENT}` })
  discount?: number;

  @ApiProperty({ required: false })
  @ValidateWhenPresent()
  @IsString({ message: 'Size must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Size cannot be empty' })
  size?: string;

  @ApiProperty({ required: false, nullable: true, description: 'null or blank clears the color' })
  @IsOptional()
  @IsString({ message: 'Color must be a string' })
  @TrimToNull()
  color?: string | null;

  @ApiProperty({
    type: [String],
    required: false,
    description:
      'Complete desired set of AttributeValue IDs for this variant. Omit to leave assignments unchanged; pass [] to clear them.',
  })
  @ValidateWhenPresent()
  @IsArray({ message: 'attributeValueIds must be an array' })
  @IsString({ each: true, message: 'Each attributeValueId must be a string' })
  attributeValueIds?: string[];
}
