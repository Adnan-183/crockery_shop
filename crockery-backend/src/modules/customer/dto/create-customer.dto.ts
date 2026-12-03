import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PHONE_PATTERN } from '../customer.utils';
import { Trim, TrimLowercase } from './transformers';

export class CreateCustomerDto {
  @ApiProperty({ required: false, example: 'Ayesha' })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  firstName?: string;

  @ApiProperty({ required: false, example: 'Khan' })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  lastName?: string;

  @ApiProperty({ required: false, example: 'ayesha@example.com', description: 'Unique per store (case-insensitive)' })
  @IsOptional()
  @IsString()
  @TrimLowercase()
  @IsEmail({}, { message: 'Email must be a valid email address' })
  @MaxLength(254)
  email?: string;

  @ApiProperty({ required: false, example: '0300-1234567', description: 'Unique per store' })
  @IsOptional()
  @IsString()
  @Trim()
  @Matches(PHONE_PATTERN, { message: 'Phone must contain 6-15 digits and common separators only' })
  phone?: string;
}
