import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PHONE_PATTERN } from '../customer.utils';
import { Trim, TrimUppercase } from './transformers';

// Required columns may be omitted but never nulled; optional columns accept null to clear.
const presentOnly = () => ValidateIf((_o, value) => value !== undefined);

export class UpdateCustomerAddressDto {
  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(50)
  label?: string | null;

  @ApiProperty({ required: false })
  @presentOnly()
  @IsString()
  @Trim()
  @IsNotEmpty({ message: 'Full name cannot be empty' })
  @MaxLength(150)
  fullName?: string;

  @ApiProperty({ required: false })
  @presentOnly()
  @IsString()
  @Trim()
  @Matches(PHONE_PATTERN, { message: 'Phone must contain 6-15 digits and common separators only' })
  phone?: string;

  @ApiProperty({ required: false })
  @presentOnly()
  @IsString()
  @Trim()
  @IsNotEmpty({ message: 'Address line 1 cannot be empty' })
  @MaxLength(255)
  addressLine1?: string;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(255)
  addressLine2?: string | null;

  @ApiProperty({ required: false })
  @presentOnly()
  @IsString()
  @Trim()
  @IsNotEmpty({ message: 'City cannot be empty' })
  @MaxLength(100)
  city?: string;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  stateProvince?: string | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(20)
  postalCode?: string | null;

  @ApiProperty({ required: false, description: 'ISO 3166-1 alpha-2 country code' })
  @presentOnly()
  @IsString()
  @TrimUppercase()
  @Matches(/^[A-Z]{2}$/, { message: 'Country must be a 2-letter ISO country code' })
  country?: string;

  @ApiProperty({
    required: false,
    description:
      'true makes this the default (the previous default is unset). false is rejected — set another address as default instead.',
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
