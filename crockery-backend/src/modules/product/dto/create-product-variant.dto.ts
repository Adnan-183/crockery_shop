import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  MAX_MONEY_AMOUNT,
  MAX_PERCENT,
  MONEY_DECIMAL_PLACES,
  MaxDecimalPlaces,
  POSTGRES_INT_MAX,
  ToNumber,
  Trim,
  TrimToNull,
  ValidateWhenPresent,
} from '../../../core/validation';

const NUMBER_OPTIONS = { allowNaN: false, allowInfinity: false };

export class CreateProductVariantDto {
  @ApiProperty({ example: 'Red, 128GB' })
  @IsString({ message: 'Name must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Name is required' })
  name!: string;

  @ApiProperty({
    example: 999.99,
    description: `JSON number (a numeric string is also accepted). 0 to ${MAX_MONEY_AMOUNT}, at most ${MONEY_DECIMAL_PLACES} decimal places.`,
  })
  @IsNotEmpty({ message: 'Price is required' })
  @ToNumber()
  @IsNumber(NUMBER_OPTIONS, { message: 'Price must be a finite number' })
  @MaxDecimalPlaces(MONEY_DECIMAL_PLACES, { message: `Price must have at most ${MONEY_DECIMAL_PLACES} decimal places` })
  @Min(0, { message: 'Price must not be negative' })
  @Max(MAX_MONEY_AMOUNT, { message: `Price must not be greater than ${MAX_MONEY_AMOUNT}` })
  price!: number;

  @ApiProperty({ example: '34qdfas324dfas342134dfasf32' })
  @IsString({ message: 'SKU must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'SKU is required' })
  sku!: string;

  @ApiProperty({
    required: false,
    example: 10,
    default: 0,
    description: `Percentage off, 0 to ${MAX_PERCENT}. JSON number (a numeric string is also accepted). Omit for no discount.`,
  })
  @ValidateWhenPresent()
  @ToNumber()
  @IsNumber(NUMBER_OPTIONS, { message: 'Discount must be a finite number' })
  @MaxDecimalPlaces(MONEY_DECIMAL_PLACES, { message: `Discount must have at most ${MONEY_DECIMAL_PLACES} decimal places` })
  @Min(0, { message: 'Discount must not be negative' })
  @Max(MAX_PERCENT, { message: `Discount must not be greater than ${MAX_PERCENT}` })
  discount?: number;

  @ApiProperty({ example: 'Large' })
  @IsString({ message: 'Size must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Size is required' })
  size!: string;

  @ApiProperty({ required: false, nullable: true, example: 'Red', description: 'Optional. Blank is stored as no color.' })
  @IsOptional()
  @IsString({ message: 'Color must be a string' })
  @TrimToNull()
  color?: string | null;

  @ApiProperty({
    example: 10,
    minimum: 0,
    maximum: POSTGRES_INT_MAX,
    description:
      'Initial stock only (seeds the inventory ledger). Integer; a numeric string is also accepted. Change it later with the inventory adjust endpoint.',
  })
  @IsNotEmpty({ message: 'Stock is required' })
  @ToNumber()
  @IsInt({ message: 'Stock must be an integer' })
  @Min(0, { message: 'Stock must not be negative' })
  @Max(POSTGRES_INT_MAX, { message: `Stock must not be greater than ${POSTGRES_INT_MAX}` })
  stock!: number;

  @ApiProperty({
    type: [String],
    required: false,
    description:
      'AttributeValue IDs to assign to this variant. At most one value per Attribute, and all values must belong to the same store.',
  })
  @IsOptional()
  @IsArray({ message: 'attributeValueIds must be an array' })
  @IsString({ each: true, message: 'Each attributeValueId must be a string' })
  attributeValueIds?: string[];
}
