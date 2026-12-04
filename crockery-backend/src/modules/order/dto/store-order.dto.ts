import { ApiProperty } from '@nestjs/swagger';
import { AdvancePaymentStatus, OrderPaymentStatus, OrderSource, OrderStatus, PaymentMethod } from '@prisma/client';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MAX_PAGE_SIZE,
  ToInteger,
  Trim,
  TrimToNull,
} from '../../../core/validation';
import {
  MERCHANT_STATUS_TARGETS,
  type MerchantStatusTarget,
} from '../order-status';

export const MAX_ORDER_SEARCH_LENGTH = 100;
export const MAX_CANCELLATION_REASON_LENGTH = 500;

// A calendar date (read as UTC) or a datetime with an explicit Z/offset. A
// datetime without a zone would be read in the server's local timezone.
const UTC_DATE_OR_ZONED_DATETIME =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/;
const DATE_MESSAGE =
  'must be YYYY-MM-DD (UTC) or an ISO 8601 datetime with Z or an offset';

export class GetStoreOrdersQueryDto {
  @ApiProperty({ example: 1, required: false })
  @IsOptional()
  @ToInteger()
  @IsInt()
  @Min(1)
  page?: number;

  @ApiProperty({
    example: 20,
    required: false,
    description: `Items per page (max ${MAX_PAGE_SIZE})`,
  })
  @IsOptional()
  @ToInteger()
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit?: number;

  @ApiProperty({
    required: false,
    description:
      'Matches order number, customer first/last name, email or phone snapshot (every word must match)',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(MAX_ORDER_SEARCH_LENGTH)
  search?: string;

  @ApiProperty({ enum: OrderStatus, required: false })
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @ApiProperty({ enum: OrderSource, required: false, description: 'Where the order came from (website checkout, WhatsApp, phone, in-store)' })
  @IsOptional()
  @IsEnum(OrderSource)
  source?: OrderSource;

  @ApiProperty({ enum: PaymentMethod, required: false })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiProperty({ enum: OrderPaymentStatus, required: false })
  @IsOptional()
  @IsEnum(OrderPaymentStatus)
  paymentStatus?: OrderPaymentStatus;

  @ApiProperty({ enum: AdvancePaymentStatus, required: false, description: 'e.g. SUBMITTED = advances waiting for review' })
  @IsOptional()
  @IsEnum(AdvancePaymentStatus)
  advancePaymentStatus?: AdvancePaymentStatus;

  @ApiProperty({ required: false, description: 'Customer in this store' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiProperty({
    required: false,
    example: '2026-09-01',
    description: 'Inclusive lower bound on createdAt. A date means 00:00 UTC.',
  })
  @IsOptional()
  @Matches(UTC_DATE_OR_ZONED_DATETIME, { message: `dateFrom ${DATE_MESSAGE}` })
  @IsISO8601({ strict: true })
  dateFrom?: string;

  @ApiProperty({
    required: false,
    example: '2026-09-30',
    description:
      'Inclusive upper bound on createdAt. A date covers that whole UTC day.',
  })
  @IsOptional()
  @Matches(UTC_DATE_OR_ZONED_DATETIME, { message: `dateTo ${DATE_MESSAGE}` })
  @IsISO8601({ strict: true })
  dateTo?: string;
}

export const MAX_ADVANCE_REVIEW_NOTE_LENGTH = 500;

export class ReviewAdvancePaymentDto {
  @ApiProperty({ enum: [AdvancePaymentStatus.VERIFIED, AdvancePaymentStatus.REJECTED] })
  @IsIn([AdvancePaymentStatus.VERIFIED, AdvancePaymentStatus.REJECTED], {
    message: 'decision must be VERIFIED or REJECTED',
  })
  decision!: 'VERIFIED' | 'REJECTED';

  @ApiProperty({ required: false, description: 'Shown to staff, e.g. why it was rejected' })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(MAX_ADVANCE_REVIEW_NOTE_LENGTH)
  note?: string | null;
}

export class UpdateOrderStatusDto {
  @ApiProperty({ enum: MERCHANT_STATUS_TARGETS, example: 'CONFIRMED' })
  @IsIn(MERCHANT_STATUS_TARGETS, {
    message: `status must be one of: ${MERCHANT_STATUS_TARGETS.join(', ')} (use the cancel endpoint to cancel)`,
  })
  status!: MerchantStatusTarget;
}

export class CancelOrderDto {
  @ApiProperty({
    required: false,
    nullable: true,
    example: 'Customer requested cancellation',
  })
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(MAX_CANCELLATION_REASON_LENGTH)
  reason?: string | null;
}
