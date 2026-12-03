import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PHONE_PATTERN } from '../customer.utils';
import { ToBoolean, Trim, TrimLowercase } from './transformers';

export class UpdateCustomerDto {
  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  firstName?: string | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(100)
  lastName?: string | null;

  @ApiProperty({ required: false, nullable: true, description: 'Send null to clear' })
  @IsOptional()
  @IsString()
  @TrimLowercase()
  @IsEmail({}, { message: 'Email must be a valid email address' })
  @MaxLength(254)
  email?: string | null;

  @ApiProperty({ required: false, nullable: true, description: 'Send null to clear' })
  @IsOptional()
  @IsString()
  @Trim()
  @Matches(PHONE_PATTERN, { message: 'Phone must contain 6-15 digits and common separators only' })
  phone?: string | null;

  @ApiProperty({ required: false, description: 'Deactivate/reactivate the customer (customers are never hard-deleted)' })
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  isActive?: boolean;
}
