import { ApiProperty } from '@nestjs/swagger';
import { AdvancePaymentMethod, PaymentMethod } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsDefined,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PHONE_PATTERN } from '../../customer/customer.utils';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimLower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trimUpper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class CheckoutShippingAddressDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  addressLine1!: string;

  @ApiProperty({ required: false })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine2?: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city!: string;

  @ApiProperty({ required: false })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  stateProvince?: string;

  @ApiProperty({ required: false })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @ApiProperty({ example: 'PK' })
  @Transform(trimUpper)
  @IsString()
  @Matches(/^[A-Z]{2}$/)
  country!: string;
}

/** Bank / wallet transaction IDs: letters, digits and dashes. */
export const ADVANCE_REFERENCE_PATTERN = /^[A-Za-z0-9-]{6,40}$/;

export class CheckoutAdvancePaymentDto {
  @ApiProperty({ enum: AdvancePaymentMethod, example: AdvancePaymentMethod.JAZZCASH })
  @IsEnum(AdvancePaymentMethod)
  method!: AdvancePaymentMethod;

  @ApiProperty({ example: '012345678901', description: 'Transaction ID from the transfer receipt' })
  @Transform(trimUpper)
  @IsString()
  @Matches(ADVANCE_REFERENCE_PATTERN, {
    message: 'Transaction ID must be 6-40 letters, digits or dashes',
  })
  reference!: string;
}

export class CheckoutDto {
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

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.COD })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @Transform(trim)
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9._~-]+$/)
  checkoutKey!: string;

  @ApiProperty({
    type: CheckoutAdvancePaymentDto,
    required: false,
    description: "Required when the store asks for an advance (deposit); rejected when it doesn't.",
  })
  @IsOptional()
  @Type(() => CheckoutAdvancePaymentDto)
  @ValidateNested()
  advancePayment?: CheckoutAdvancePaymentDto;
}
