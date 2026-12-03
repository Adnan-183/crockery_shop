import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { PHONE_PATTERN } from '../customer.utils';
import { Trim, TrimUppercase } from './transformers';

export class CreateCustomerAddressDto {
  @ApiProperty({ required: false, example: 'Home' })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(50)
  label?: string;

  @ApiProperty({ example: 'Ayesha Khan', description: 'Recipient name' })
  @IsString()
  @Trim()
  @IsNotEmpty({ message: 'Full name is required' })
  @MaxLength(150)
  fullName!: string;

  @ApiProperty({ example: '0300-1234567' })
  @IsString()
  @Trim()
  @Matches(PHONE_PATTERN, { message: 'Phone must contain 6-15 digits and common separators only' })
  phone!: string;

  @ApiProperty({ example: 'House 12, Street 4, DHA Phase 5' })
  @IsString()
  @Trim()
  @IsNotEmpty({ message: 'Address line 1 is required' })
  @MaxLength(255)
  addressLine1!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(255)
  addressLine2?: string;

  @ApiProperty({ example: 'Karachi' })
  @IsString()
  @Trim()
  @IsNotEmpty({ message: 'City is required' })
  @MaxLength(100)
  city!: string;

  @ApiProperty({ required: false, example: 'Sindh' })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  stateProvince?: string;

  @ApiProperty({ required: false, example: '75500' })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(20)
  postalCode?: string;

  @ApiProperty({ example: 'PK', description: 'ISO 3166-1 alpha-2 country code' })
  @IsString()
  @TrimUppercase()
  @Matches(/^[A-Z]{2}$/, { message: 'Country must be a 2-letter ISO country code' })
  country!: string;

  @ApiProperty({ required: false, description: "Make this the customer's default address. A customer's first address is always default." })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}
