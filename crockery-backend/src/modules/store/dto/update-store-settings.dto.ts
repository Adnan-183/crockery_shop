import { ApiProperty } from '@nestjs/swagger';
import { AdvancePaymentMethod } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  IsIanaTimezone,
  NormalizeTimezone,
  ValidateWhenPresent,
} from '../../../core/validation';

/**
 * 3-letter, uppercase, ISO-4217-shaped. Not checked against a fixed currency
 * list: no such list exists anywhere in this codebase today (the only prior
 * reference was the literal default `'PKR'` at store creation), and building
 * one is a business-policy decision for later, not something to invent here.
 */
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

const trimUppercase = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const MAX_ADVANCE_ACCOUNTS = 5;

/** One account customers transfer an advance (deposit) to. Shown publicly at checkout. */
export class AdvancePaymentAccountDto {
  @ApiProperty({ enum: AdvancePaymentMethod, example: AdvancePaymentMethod.BANK_TRANSFER })
  @IsEnum(AdvancePaymentMethod)
  method!: AdvancePaymentMethod;

  @ApiProperty({ example: 'Basant Kites (Pvt) Ltd' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  accountTitle!: string;

  @ApiProperty({ example: 'PK36SCBL0000001123456702', description: 'IBAN, account number or wallet mobile number' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  accountNumber!: string;

  @ApiProperty({ required: false, example: 'Meezan Bank' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  bankName?: string;
}

/**
 * PATCH body for /stores/:storeId/settings. Every field is optional (a field
 * left out of the body is unchanged). `currency` and `timezone`, when present,
 * must be valid and non-null (an explicit `null` is a 400); `preorderShipsFrom`,
 * `advancePaymentPercent` and `advancePaymentAccounts` accept `null` to switch
 * that feature off.
 *
 * This DTO changes only the Store's OWN configured currency/timezone. It
 * never reads or writes Product, ProductVariant, Order or Payment rows, and
 * changing `currency` never converts any existing price.
 */
export class UpdateStoreSettingsDto {
  @ApiProperty({
    required: false,
    example: 'PKR',
    description:
      "The store's currency, as a 3-letter uppercase code (ISO-4217-style, e.g. PKR, USD, INR). " +
      'Changing this does NOT convert existing Product/ProductVariant prices — it only records ' +
      'which currency the store is configured to use. Omit to leave it unchanged.',
  })
  @ValidateWhenPresent()
  @IsString({ message: 'currency must be a string' })
  @Transform(trimUppercase)
  @Matches(CURRENCY_CODE_PATTERN, {
    message: 'currency must be a 3-letter code, like PKR, USD or INR',
  })
  currency?: string;

  @ApiProperty({
    required: false,
    example: 'Asia/Karachi',
    description:
      "The store's IANA timezone identifier (e.g. Asia/Karachi, Asia/Dubai, Europe/London, " +
      'America/New_York). Omit to leave it unchanged.',
  })
  @ValidateWhenPresent()
  @IsString({ message: 'timezone must be a string' })
  @NormalizeTimezone()
  @IsIanaTimezone()
  timezone?: string;

  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    format: 'date-time',
    example: '2027-02-09T19:00:00.000Z',
    description:
      'While this date is in the future the store takes pre-bookings: orders are accepted now and ' +
      'delivered (and paid, COD) from this date. Send null to stop pre-booking. Omit to leave it unchanged.',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'preorderShipsFrom must be an ISO date-time' })
  preorderShipsFrom?: Date | null;

  @ApiProperty({
    required: false,
    nullable: true,
    example: 20,
    description:
      'Percent of each order total the customer pays upfront by manual transfer (1-100), verified by staff. ' +
      'Needs at least one account. Send null to stop asking for an advance.',
  })
  @IsOptional()
  @IsInt({ message: 'advancePaymentPercent must be a whole number' })
  @Min(1)
  @Max(100)
  advancePaymentPercent?: number | null;

  @ApiProperty({ required: false, nullable: true, type: [AdvancePaymentAccountDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ADVANCE_ACCOUNTS)
  @ValidateNested({ each: true })
  @Type(() => AdvancePaymentAccountDto)
  advancePaymentAccounts?: AdvancePaymentAccountDto[] | null;
}
