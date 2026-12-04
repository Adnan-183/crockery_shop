import { ApiProperty } from '@nestjs/swagger';
import { AdvancePaymentMethod, OrderSource } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PHONE_PATTERN } from '../../customer/customer.utils';
import {
  ADVANCE_REFERENCE_PATTERN,
  CheckoutShippingAddressDto,
} from './checkout.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimLower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trimUpper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Channels staff can record. WEBSITE orders only come from storefront checkout. */
export const MANUAL_ORDER_SOURCES = [
  OrderSource.WHATSAPP,
  OrderSource.PHONE,
  OrderSource.IN_STORE,
] as const;
export type ManualOrderSource = (typeof MANUAL_ORDER_SOURCES)[number];

export const MAX_MANUAL_ORDER_LINES = 50;
export const MAX_MANUAL_ORDER_QUANTITY = 999;
export const MAX_ORDER_NOTE_LENGTH = 1000;

export class ManualOrderItemDto {
  @ApiProperty()
  @IsUUID()
  productVariantId!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_MANUAL_ORDER_QUANTITY)
  quantity!: number;
}

/** An advance the customer already sent and staff have seen — recorded as verified. */
export class ManualOrderAdvanceDto {
  @ApiProperty({ enum: AdvancePaymentMethod })
  @IsEnum(AdvancePaymentMethod)
  method!: AdvancePaymentMethod;

  @ApiProperty({ example: '012345678901' })
  @Transform(trimUpper)
  @IsString()
  @Matches(ADVANCE_REFERENCE_PATTERN, {
    message: 'Transaction ID must be 6-40 letters, digits or dashes',
  })
  reference!: string;

  @ApiProperty({ example: 2000, description: 'Amount received, in the store currency' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount!: number;
}

export class CreateManualOrderDto {
  @ApiProperty({ enum: MANUAL_ORDER_SOURCES, example: OrderSource.WHATSAPP })
  @IsIn(MANUAL_ORDER_SOURCES, {
    message: `source must be one of: ${MANUAL_ORDER_SOURCES.join(', ')}`,
  })
  source!: ManualOrderSource;

  @ApiProperty({ type: [ManualOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one product' })
  @ArrayMaxSize(MAX_MANUAL_ORDER_LINES)
  @Type(() => ManualOrderItemDto)
  @ValidateNested({ each: true })
  items!: ManualOrderItemDto[];

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @ApiProperty({ required: false })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Matches(PHONE_PATTERN)
  phone!: string;

  @ApiProperty({ required: false })
  @Transform(trimLower)
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiProperty({ type: CheckoutShippingAddressDto })
  @IsDefined()
  @Type(() => CheckoutShippingAddressDto)
  @ValidateNested()
  shippingAddress!: CheckoutShippingAddressDto;

  @ApiProperty({ required: false, description: 'Internal note for staff; not shown to the customer' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(MAX_ORDER_NOTE_LENGTH)
  note?: string;

  @ApiProperty({ type: ManualOrderAdvanceDto, required: false })
  @IsOptional()
  @Type(() => ManualOrderAdvanceDto)
  @ValidateNested()
  advancePayment?: ManualOrderAdvanceDto;

  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Idempotency key: a retried submit with the same key returns the same order',
  })
  @Transform(trim)
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9._~-]+$/)
  orderKey!: string;
}
